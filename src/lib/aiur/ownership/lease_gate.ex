defmodule Aiur.Ownership.LeaseGate do
  @moduledoc """
  Lease effects for `Aiur.Ownership`: reclaim an expired lease at dispatch, heartbeat the lease of
  a running ticket, and the one-release `nuc:*` compatibility alias.

  The heartbeat runs every minute from `Aiur.Ownership.Fence`, one task per registered run, so it
  does not depend on tracker polling and no GitHub call runs on the orchestrator process. It reads
  the ref only when the registered claim is due for renewal (half the TTL left), then extends it
  with a compare-and-set write at the same epoch.

  Tests inject `:ownership_reclaim_fun`, `:ownership_heartbeat_fun`, `:ownership_read_fun`,
  `:ownership_unlabel_fun`, `:lease_registered_fun`, `:lease_register_fun`, `:lease_fence_fun` and `:now`.
  """

  require Logger

  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Orchestrator.DispatchPolicy
  alias Aiur.Orchestrator.DispatchPolicy.IssueStates
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.Ownership.{ExternalClaims, Fence, GitHubRef, Lease, Projection, Record}

  @doc """
  Compatibility alias, kept for one release after #8625: a ticket carrying another lifecycle
  prefix's active state label (such as `nuc:in-progress`) and no lease is held by that machine.
  The `human:todo` intake marker is not a machine's prefix (#8794). Returns the label, or nil.
  """
  @spec legacy_owner(Aiur.Issue.t()) :: String.t() | nil
  def legacy_owner(%{labels: [_ | _]} = issue) do
    legacy_owner(issue, GitHubConfig.label_prefix(), DispatchPolicy.active_state_set(), DispatchPolicy.terminal_state_set())
  rescue
    # Unreadable settings must not open a ticket another machine may hold.
    _ -> "unknown:unreadable-settings"
  end

  def legacy_owner(_issue), do: nil

  @doc "`legacy_owner/1` with the local prefix and state sets supplied."
  @spec legacy_owner(map(), String.t(), MapSet.t(), MapSet.t()) :: String.t() | nil
  def legacy_owner(%{labels: labels}, prefix, active_states, terminal_states) when is_list(labels) do
    labels
    |> Enum.reject(&(&1 |> String.trim() |> String.downcase() |> String.starts_with?("human:")))
    |> IssueStates.foreign_active_state_label(prefix, active_states, terminal_states)
  end

  @doc """
  Takes over `observed` (another machine's expired lease) for `self`. On a win the previous
  owner's `gateway:` label is removed and ours added, best effort.
  """
  @spec reclaim(Aiur.Issue.t(), map(), {String.t(), String.t(), map()}, keyword()) :: {:won, Record.t()} | {:lost, Record.t()} | {:unknown, term()}
  def reclaim(issue, observed, {repo, ticket, self}, opts) do
    reclaim = Keyword.get(opts, :ownership_reclaim_fun, &GitHubRef.reclaim/5)
    claimant = Map.merge(self, %{actor: %{kind: "daemon", id: self.daemon_key}})
    previous = observed.record

    case reclaim.(repo, ticket, observed, claimant, opts) do
      {:won, record} = won ->
        Logger.info("Reclaimed ##{ticket} in #{repo} from #{previous.gateway_label} (lease expired #{previous.lease_expires_at}); epoch #{record.epoch}")
        if ExternalClaims.external?(previous), do: ExternalClaims.alert_expired(previous, opts)
        take_over_labels(issue, previous, self, opts)
        won

      other ->
        other
    end
  end

  defp take_over_labels(issue, previous, self, opts) do
    old = Projection.slug(previous.gateway_label, previous.gateway_id)
    new = Projection.slug(self.gateway_label, self.gateway_id)
    stale = if old != new and old in Projection.gateway_labels(issue.labels || []), do: [old], else: []
    relabel(issue, new, stale, Keyword.put(opts, :force_project, true))
  end

  @doc """
  Moves the `gateway:` labels of a ticket we reclaimed onto ours: removes each `stale` slug and
  adds `mine` when missing. Best effort; a failed write is retried by the next poll or dispatch,
  where `Aiur.Ownership.Projection` answers `{:relabel, mine, stale}` again for a reclaimed ref.
  """
  @spec relabel(map(), String.t(), [String.t()], keyword()) :: :ok
  def relabel(issue, mine, stale, opts) do
    unlabel = Keyword.get(opts, :ownership_unlabel_fun, &TicketTransition.write_marker(&1, :remove, &2, writer: :ownership))
    Enum.each(stale, &unlabel.(to_string(issue.identifier), "gateway:" <> &1))

    if Keyword.get(opts, :force_project, false) or mine not in Projection.gateway_labels(issue.labels || []),
      do: Keyword.get(opts, :ownership_label_fun, &Projection.project/2).(issue, mine)

    :ok
  end

  @doc """
  Renews the lease of a running ticket when its registered claim is due. Never raises; a lost or
  unknown write is left to the fence, which stops the run once the ref names another owner or our
  own lease is about to expire. `issue` needs only its `identifier`.
  """
  @spec heartbeat(map(), keyword()) :: :ok | {:renewed, Record.t()} | {:skipped, term()}
  def heartbeat(issue, opts \\ []) do
    registered = Keyword.get(opts, :lease_registered_fun, &Fence.registered/1)
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)

    with {:ok, %Record{} = mine} <- registered.(to_string(issue.identifier)),
         true <- Lease.renew_due?(mine, now) || {:skipped, :not_due},
         {:ok, observed} <- current(issue, mine, opts) do
      renew(issue, mine, observed, opts)
    else
      {:skipped, _} = skipped -> skipped
      other -> {:skipped, other}
    end
  rescue
    error -> {:skipped, {:error, Exception.message(error)}}
  end

  defp current(issue, mine, opts) do
    read = Keyword.get(opts, :ownership_read_fun, &GitHubRef.read/3)

    case read.(mine.repo, mine.ticket, []) do
      {:ok, %{record: %Record{state: "owned", gateway_id: id, daemon_key: key, epoch: epoch}} = observed}
      when id == mine.gateway_id and key == mine.daemon_key and epoch == mine.epoch ->
        {:ok, observed}

      {:ok, _moved} ->
        # Ask the fence now, so the orchestrator stops a displaced run before its next write.
        _ = Keyword.get(opts, :lease_fence_fun, &Fence.check/1).(to_string(issue.identifier))
        {:skipped, :moved}

      {:unknown, why} ->
        Logger.warning("Lease heartbeat for ##{mine.ticket} in #{mine.repo} could not read the ref: #{inspect(why)}")
        {:skipped, {:unreadable, why}}
    end
  end

  defp renew(issue, mine, observed, opts) do
    heartbeat = Keyword.get(opts, :ownership_heartbeat_fun, &GitHubRef.heartbeat/4)

    case heartbeat.(mine.repo, mine.ticket, observed, Keyword.take(opts, [:now])) do
      {:won, record} ->
        Keyword.get(opts, :lease_register_fun, &Fence.renewed/2).(issue, record)
        {:renewed, record}

      other ->
        Logger.warning("Lease heartbeat for ##{mine.ticket} in #{mine.repo} not written: #{inspect(other)}")
        {:skipped, other}
    end
  end
end
