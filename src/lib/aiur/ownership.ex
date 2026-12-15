defmodule Aiur.Ownership do
  @moduledoc """
  Dispatch gate for durable ticket ownership (`instance.ownership: github`).

  `ensure_owned/2` runs before every agent start. Tests inject `:ownership_enabled`,
  `:ownership_read_fun`, `:ownership_claim_fun` and `:ownership_self`.
  """

  alias Aiur.Gateway.Placement
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Ownership.{ExternalClaims, Fence, GitHubRef, Lease, LeaseGate, PeerState}
  alias Aiur.Ownership.Projection
  alias Aiur.Ownership.Record
  alias Aiur.Ownership.View
  alias Aiur.Ownership.WaitingLabel

  @type result :: {:ok, Record.t()} | :disabled | {:declined, :not_owner | :unknown | :ambiguous | :placement, term()}

  @spec enabled?() :: boolean()
  def enabled? do
    match?({:ok, %{instance: %{ownership: "github"}}}, Aiur.Config.settings())
  end

  @spec ensure_owned(Aiur.Issue.t(), keyword()) :: result()
  def ensure_owned(issue, opts \\ []) do
    if Keyword.get_lazy(opts, :ownership_enabled, &enabled?/0) do
      gate(issue, opts)
    else
      # Off means no ownership hold of any kind, labels included (#8794).
      case Placement.check(issue, opts) do
        :unchanged -> :disabled
        {:hold, reason} -> {:declined, :placement, reason}
      end
    end
  end

  # Compatibility alias for one release (#8625), `github` only: another prefix's active state label,
  # such as `nuc:in-progress`, holds a ticket that has no lease yet. Remove with the `nuc:*` family.
  defp legacy_owner(issue, opts), do: Keyword.get(opts, :legacy_owner_fun, &LeaseGate.legacy_owner/1).(issue)

  @doc "Durable owner of the ticket from the GitHub ref, or `:unknown` when absent, released or unreadable."
  @spec owner(Aiur.Issue.t(), keyword()) :: {:owner, :self | :other} | :unknown
  def owner(issue, opts \\ []) do
    read = Keyword.get(opts, :ownership_read_fun, &GitHubRef.read/3)

    with {:ok, self} <- self_identity(opts),
         {:ok, repo} <- repo(issue),
         {:ok, %{record: %{state: "owned"} = record}} <- read.(repo, ticket_key(issue), []) do
      if match?({:ok, _}, classify(record, self)), do: {:owner, :self}, else: {:owner, :other}
    else
      _ -> :unknown
    end
  end

  defp gate(issue, opts) do
    read = Keyword.get(opts, :ownership_read_fun, &GitHubRef.read/3)
    claim = Keyword.get(opts, :ownership_claim_fun, &GitHubRef.claim/4)
    ticket = ticket_key(issue)

    with {:ok, self} <- self_identity(opts),
         {:ok, repo} <- repo(issue) do
      started_at = DateTime.utc_now()
      observed = read.(repo, ticket, [])
      remember(repo, ticket, observed, started_at)
      if Keyword.get(opts, :waiting_pass, true), do: waiting_pass(issue, repo, ticket, observed, self, opts)

      label = if ref_read(observed) == :unowned, do: legacy_owner(issue, opts)

      case Projection.reconcile(projection_ref(observed), %{labels: issue.labels, self: self}) do
        _decision when is_binary(label) -> {:declined, :not_owner, {:legacy_label, label}}
        {:ambiguous, reason} -> ambiguous(issue, reason, observed, opts)
        {:assignment_request, slugs} -> assignment_request(issue, slugs)
        {:hint_other, slug} -> {:declined, :not_owner, {:label_hint, slug}}
        decision -> proceed(decision, observed, issue, {claim, repo, ticket, self}, opts)
      end
    else
      {:error, why} -> {:declined, :unknown, why}
    end
  end

  @doc """
  Per-poll pass for a ticket this daemon is already running. The ref is not re-read: a running
  ticket was owned at dispatch, so the polled labels are reconciled against the claim registered
  with the fence (or our own identity). The lease heartbeat runs from `Aiur.Ownership.Fence`.
  """
  @spec poll_reconcile(Aiur.Issue.t(), keyword()) :: :ok
  def poll_reconcile(issue, opts \\ []) do
    with true <- Keyword.get_lazy(opts, :ownership_enabled, &enabled?/0),
         {:ok, self} <- self_identity(opts) do
      registered = Keyword.get(opts, :lease_registered_fun, &Fence.registered/1)

      mine =
        case registered.(to_string(issue.identifier)) do
          {:ok, %Record{} = record} -> record
          _ -> self
        end

      case Projection.reconcile({:owned, mine}, %{labels: issue.labels, self: self}) do
        {:project, slug} -> Keyword.get(opts, :ownership_label_fun, &Projection.project/2).(issue, slug)
        {:relabel, slug, stale} -> LeaseGate.relabel(issue, slug, stale, opts)
        {:ambiguous, reason} -> alert(issue, reason, opts)
        _ -> :ok
      end
    end

    :ok
  end

  # Delegator housekeeping on every dispatch look at the ticket; never affects the dispatch result.
  defp waiting_pass(issue, repo, ticket, observed, self, opts) do
    fun = Keyword.get(opts, :waiting_fun, &WaitingLabel.run/5)
    fun.(issue, repo, ticket, ref_read(observed), self.gateway_id)
  end

  defp ref_gateway_id({:owned, record}), do: record.gateway_id
  defp ref_gateway_id(_other), do: nil

  defp ref_read({:ok, %{record: %{state: "owned"} = record}}), do: {:owned, record}
  defp ref_read({:ok, _absent_or_released}), do: :unowned
  defp ref_read({:unknown, why}), do: {:unreadable, why}

  defp projection_ref({:ok, %{record: %Record{state: "released"} = record}} = observed) do
    if ExternalClaims.external?(record), do: :external_released, else: ref_read(observed)
  end

  defp projection_ref(observed), do: ref_read(observed)

  # An unreadable ref already holds dispatch; the alert is added only when a gateway label shows
  # someone expects this ticket to be owned.
  defp ambiguous(issue, :ref_unreadable, {:unknown, why}, opts) do
    # With REST failing too, the dispatcher raises the ticket's one attention after repeated polls.
    if Projection.gateway_labels(issue.labels) != [] and not match?({:rest_fallback_failed, _, _}, why),
      do: alert(issue, :ref_unreadable, opts)

    {:declined, :unknown, why}
  end

  defp ambiguous(issue, reason, observed, opts) do
    alert(issue, reason, opts, observed |> ref_read() |> ref_gateway_id())
    {:declined, :ambiguous, reason}
  end

  defp alert(issue, reason, opts, ref_gateway_id \\ nil) do
    case Keyword.get(opts, :ownership_alert_fun) do
      nil -> Projection.alert_ambiguous(issue, reason, ref_gateway_id: ref_gateway_id)
      fun -> fun.(issue, reason)
    end
  end

  defp assignment_request(issue, slugs) do
    require Logger
    Logger.info("Ticket ##{issue.identifier} has gateway label(s) #{inspect(slugs)} but no ownership ref or state label; treated as an assignment request, not dispatched")
    {:declined, :not_owner, {:assignment_request, slugs}}
  end

  defp proceed(decision, observed, issue, {claim, repo, ticket, self}, opts) do
    result =
      case observed do
        {:ok, read} -> place_or_claim(read, issue, {claim, repo, ticket, self}, opts)
        {:unknown, why} -> {:declined, :unknown, why}
      end

    # Best effort: a failed label write never undoes a claim; the next poll retries.
    case {result, decision} do
      {{:ok, _}, {:relabel, slug, stale}} ->
        LeaseGate.relabel(issue, slug, stale, opts)

      {{:ok, _}, decision} when decision == :unlabelled or (is_tuple(decision) and elem(decision, 0) == :project) ->
        Keyword.get(opts, :ownership_label_fun, &Projection.project/2).(issue, Projection.slug(self.gateway_label, self.gateway_id))

      _ ->
        :ok
    end

    result
  end

  defp place_or_claim(%{record: %{state: "owned"} = record} = observed, issue, {_claim, repo, ticket, self}, opts) do
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)

    case {classify(record, self), Lease.expired?(record, now)} do
      {{:ok, _}, _} -> placed(issue, opts, fn -> renew_if_due(record, observed, {repo, ticket}, now, opts) end)
      {declined, false} -> declined
      {_foreign, true} -> placed(issue, opts, fn -> reclaim(issue, observed, {repo, ticket, self}, opts) end)
    end
  end

  defp place_or_claim(observed, issue, {claim, repo, ticket, self}, opts) do
    case Placement.plan(observed, repo, self, issue, opts) do
      :unchanged -> claim_it(claim, repo, ticket, self)
      {:hold, reason} -> {:declined, :placement, reason}
      {:place, target} -> place_ticket(observed, {repo, ticket, self, target}, opts)
    end
  end

  defp place_ticket(observed, {repo, ticket, self, target}, opts) do
    started_at = DateTime.utc_now()
    place = Keyword.get(opts, :ownership_place_fun, &GitHubRef.place/5)

    case outcome(place.(repo, ticket, observed, target, []), repo, ticket, started_at) do
      {:ok, record} ->
        if record.reason == "transfer", do: remember_delegation(repo, ticket, record, opts)
        classify(record, self)

      declined ->
        declined
    end
  end

  defp remember_delegation(repo, ticket, record, opts) do
    add = Keyword.get(opts, :ownership_delegation_fun, &PeerState.add_delegation/1)
    add.(%{repo: repo, ticket: ticket, gateway_id: record.gateway_id, epoch: record.epoch, at: record.at})
  end

  defp claim_it(claim, repo, ticket, self) do
    started_at = DateTime.utc_now()
    claimant = Map.merge(self, %{actor: %{kind: "daemon", id: self.daemon_key}, reason: "dispatch"})
    outcome(claim.(repo, ticket, claimant, []), repo, ticket, started_at)
  end

  defp remember(repo, ticket, {:ok, %{record: %Record{} = record}}, at), do: View.put("#{repo}##{ticket}", record, at)
  defp remember(_repo, _ticket, _observed, _at), do: :ok

  # Placement is checked before any lease write, so a machine never reclaims a ticket it cannot run.
  defp placed(issue, opts, write) do
    case Placement.check(issue, opts) do
      :unchanged -> write.()
      {:hold, reason} -> {:declined, :placement, reason}
    end
  end

  # Our own lease is renewed by compare-and-set before a run starts: if it expired and another
  # machine reclaimed it after our read, the write loses and we decline instead of running twice.
  # A pre-lease record never expires; the running ticket's heartbeat upgrades it.
  defp renew_if_due(record, observed, {repo, ticket}, now, opts) do
    if Lease.status(record, now) != :none and Lease.renew_due?(record, now) do
      renew = Keyword.get(opts, :ownership_heartbeat_fun, &GitHubRef.heartbeat/4)
      outcome(renew.(repo, ticket, observed, now: now), repo, ticket, DateTime.utc_now())
    else
      {:ok, record}
    end
  end

  # Another machine's expired lease is taken over by compare-and-set.
  defp reclaim(issue, observed, {repo, ticket, _self} = target, opts) do
    outcome(LeaseGate.reclaim(issue, observed, target, opts), repo, ticket, DateTime.utc_now())
  end

  defp outcome(result, repo, ticket, started_at) do
    case result do
      {:won, won} ->
        remember(repo, ticket, {:ok, %{record: won}}, started_at)
        {:ok, won}

      {:lost, current} ->
        remember(repo, ticket, {:ok, %{record: current}}, started_at)
        {:declined, :not_owner, current}

      {:unknown, why} ->
        {:declined, :unknown, why}
    end
  end

  defp classify(%{gateway_id: id, daemon_key: key} = record, %{gateway_id: id, daemon_key: key}), do: {:ok, record}
  defp classify(record, _self), do: {:declined, :not_owner, record}

  @doc false
  @spec ticket_key(Aiur.Issue.t()) :: String.t()
  def ticket_key(%{pr_head_ref: ref, identifier: id}) when is_binary(ref), do: "pr-" <> to_string(id)
  def ticket_key(%{identifier: id}), do: to_string(id)

  defp repo(issue) do
    case Aiur.Issue.tracker_identity(issue) do
      %{status: :joinable, owner: o, repository: r} when is_binary(o) and is_binary(r) -> {:ok, "#{o}/#{r}"}
      _ -> configured_repo()
    end
  end

  defp configured_repo do
    case GitHubConfig.repo() do
      repo when is_binary(repo) -> {:ok, repo}
      _ -> {:error, :no_repository}
    end
  end

  defp self_identity(opts) do
    case Keyword.get(opts, :ownership_self) do
      %{} = self ->
        {:ok, self}

      nil ->
        with %{gateway_id: id, gateway_label: label} when is_binary(id) <- Aiur.Gateway.Identity.current(),
             {:ok, key} <- Aiur.Identity.instance_key() do
          {:ok, %{gateway_id: id, gateway_label: label, daemon_key: key}}
        else
          _ -> {:error, :no_gateway_identity}
        end
    end
  end

  @doc false
  @spec view_key(Aiur.Issue.t()) :: {:ok, String.t()} | {:error, :no_repository}
  def view_key(issue) do
    with {:ok, repo} <- repo(issue), do: {:ok, "#{repo}##{ticket_key(issue)}"}
  end

  @doc "Classifies the local view for an issue without reading its ref."
  @spec view_status(Aiur.Issue.t(), keyword()) :: :allowed | :foreign | :unknown
  def view_status(issue, opts \\ []) do
    if Keyword.get_lazy(opts, :ownership_enabled, &enabled?/0) do
      case view_key(issue) do
        {:ok, key} -> classify_view(View.lookup(key), opts)
        {:error, _} -> :unknown
      end
    else
      :allowed
    end
  end

  defp classify_view({:owner, %{gateway_id: id, daemon_key: daemon}}, opts) do
    case self_identity(opts) do
      {:ok, %{gateway_id: ^id, daemon_key: ^daemon}} -> :allowed
      {:ok, _} -> :foreign
      {:error, _} -> :unknown
    end
  end

  defp classify_view(:unknown, _opts), do: :unknown
  defp classify_view(_available, _opts), do: :allowed
end
