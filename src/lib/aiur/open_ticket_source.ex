defmodule Aiur.OpenTicketSource do
  @moduledoc """
  Event-sourced projection of every open ticket on the repository.

  The orchestrator only ever sees the slice of the tracker it dispatches from:
  its candidate poll is scoped to the configured `agent:*` active-state labels,
  so an unlabelled ticket is invisible to every existing fleet surface. The
  Tickets panel needs the whole open backlog — including the tickets nobody has
  routed yet — which is exactly the set no other provider holds.

  ## Where the backlog comes from now

  The source used to poll GitHub for the open listing on a timer. Every
  ticket's state is now already deposited in `Aiur.GitHub.ResourceStore` by the
  `issues` webhook delivery (`opened`, `closed`, `reopened`, `labeled`,
  `unlabeled`, `edited`, `deleted`, `transferred`) **before** the event is
  published — see `Aiur.Events.GithubWebhook.Deposit` — and Aiur's own label
  and ticket mutations write through the same store. So this source subscribes
  to `:issue` and `:issue_labels` store changes and maintains the whole open
  backlog from that event stream, no listing required in steady state.

  **Keep exactly one listing per boot**: a bootstrap read establishes the
  baseline the event stream then maintains, so a restart never starts empty.
  Re-listing also happens when `Aiur.Webhooks.ModeRegistry` reports the
  repository `degraded` — the one case where deliveries are known to be dropped
  — when it reports `recovered` (the trailing edge, where the gap's dropped
  deliveries are re-read), and on an explicit `refresh/1` (a real demand, e.g.
  after the dashboard's own mutation). That is gap-based re-convergence, never a
  clock.

  It holds **no timer** and performs **no GitHub reads** in steady state.
  `Aiur.GitHub.ViewStateSweep` does not sweep it; the event stream is the
  refresh. The one steady-state read left anywhere is the low-frequency
  divergence watermark `Aiur.GitHub.ViewStateSweep` runs — a single cheap
  `updated_at`-ordered head page that records poller corroboration for the
  issue family (so webhook loss can still degrade the repo) and re-lists the
  sources when GitHub is ahead of the store.

  The projection keeps the last successful listing as last-known-good and
  reports a named stale/unavailable status on failure rather than presenting an
  empty list as fresh truth. Only a successful listing marks the projection
  `:available`; a failed listing leaves it `:stale`/`:unavailable` until the
  next one succeeds, no matter how many store events arrive in between. It is
  modelled on `Aiur.BuildOrder.AdHocSource`, which solves the same problem for
  the Ad Hoc overlay.
  """

  use GenServer

  require Logger

  alias Aiur.GitHub.{Access, Config, Issues, ViewStateSweep}
  alias Aiur.Issue
  alias Aiur.OpenTicketSource.{Fetch, Snapshot}
  alias Aiur.TicketLedger.ReasonLabelRetirement
  alias Aiur.Webhooks.ModeRegistry

  @topic "open_tickets:changed"

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    case Keyword.get(opts, :name, __MODULE__) do
      nil -> GenServer.start_link(__MODULE__, opts)
      name -> GenServer.start_link(__MODULE__, opts, name: name)
    end
  end

  @doc "Returns the current open-ticket snapshot."
  @spec snapshot(GenServer.server()) :: Snapshot.t()
  def snapshot(server \\ __MODULE__) do
    GenServer.call(server, :snapshot)
  catch
    :exit, _reason -> %Snapshot{}
  end

  @doc false
  @spec snapshot_for_index(GenServer.server(), timeout()) :: Snapshot.t() | {:error, :timeout | :unavailable}
  def snapshot_for_index(server, timeout) do
    GenServer.call(server, :snapshot, timeout)
  catch
    :exit, {:timeout, _call} -> {:error, :timeout}
    :exit, _reason -> {:error, :unavailable}
  end

  @doc "Labels of open ticket `number`; `nil` when the ticket or current snapshot is unavailable."
  @spec ticket_labels(integer(), GenServer.server()) :: [String.t()] | nil
  def ticket_labels(number, server \\ __MODULE__) do
    case snapshot_for_index(server, 200) do
      %Snapshot{tickets: tickets} ->
        case Enum.find(tickets, &(&1.identifier == Integer.to_string(number))) do
          nil -> nil
          ticket -> ticket.labels
        end

      _ ->
        nil
    end
  end

  @doc "Subscribes the caller to open-ticket change broadcasts."
  @spec subscribe() :: :ok | {:error, term()}
  def subscribe, do: Phoenix.PubSub.subscribe(Aiur.PubSub, @topic)

  @spec topic() :: String.t()
  def topic, do: @topic

  @doc "Requests an out-of-band re-list (async)."
  @spec refresh(GenServer.server()) :: :ok
  def refresh(server \\ __MODULE__),
    do: GenServer.cast(server, {:refresh, Access.origin()})

  @doc "Synchronously re-lists and returns the resulting snapshot (test/support)."
  @spec refresh_sync(GenServer.server()) :: Snapshot.t()
  def refresh_sync(server \\ __MODULE__), do: GenServer.call(server, :refresh_sync, :infinity)

  @impl true
  def init(opts) do
    Process.flag(:trap_exit, true)

    state = %{
      snapshot: %Snapshot{},
      # The projection: issue number (string) => ticket. The event stream
      # reconciles one entry at a time; the snapshot is derived from this map.
      tickets: %{},
      # Whether a bootstrap listing has ever succeeded. Only a successful listing
      # establishes that the projection is complete; until one lands — or after
      # one fails — the projection may be missing events the stream never carried,
      # and a store event must not upgrade it back to `:available`.
      baseline_ok?: false,
      fetch_attempted?: false,
      truncated?: false,
      repo: nil,
      request_fun: Keyword.get(opts, :request_fun, &Access.default_request_fun/1),
      repo_fun: Keyword.get(opts, :repo_fun, &Access.parse_repo/0),
      token_fun: Keyword.get(opts, :token_fun, &Access.require_token/0),
      now_fun: Keyword.get(opts, :now_fun, &DateTime.utc_now/0),
      label_prefix: Keyword.get(opts, :label_prefix, safe_label_prefix()),
      github_fun: Keyword.get(opts, :github_fun, &github_tracker?/0),
      fetch_task: nil,
      fetch_started_at: nil,
      fetch_events: :queue.new(),
      fetch_again?: false,
      fetch_waiters: [],
      retirement: if(Keyword.get(opts, :retire_reason_labels?, false), do: :pending)
    }

    state = %{state | repo: resolve_repo(state.repo_fun)}
    if state.github_fun.(), do: subscribe_to_events()
    if Keyword.get(opts, :poll_on_start, true), do: send(self(), :poll)
    {:ok, state}
  end

  @impl true
  def handle_call(:snapshot, _from, state), do: {:reply, state.snapshot, state}

  def handle_call(:refresh_sync, from, state) do
    state = %{state | fetch_waiters: [from | state.fetch_waiters]}

    if state.fetch_task do
      {:noreply, %{state | fetch_again?: true}}
    else
      {:noreply, start_fetch(state, false)}
    end
  end

  @impl true
  # Listing is brokered and can take minutes after boot. Keep the projection
  # responsive while it runs; store changes are buffered and replayed after the
  # baseline so newer events win over the listing snapshot.
  def handle_cast({:refresh, origin}, state) do
    {:noreply, start_fetch(state, origin)}
  end

  @impl true
  # The one boot listing establishes the baseline; it must not hold snapshot
  # callers behind the broker's multi-page REST read.
  def handle_info(:poll, state), do: {:noreply, start_fetch(state, false)}

  def handle_info({ref, result}, %{retirement: %{ref: ref}} = state) do
    Process.demonitor(ref, [:flush])
    {:noreply, %{state | retirement: ReasonLabelRetirement.finish(result)}}
  end

  def handle_info({:DOWN, ref, :process, _pid, reason}, %{retirement: %{ref: ref}} = state),
    do: {:noreply, %{state | retirement: ReasonLabelRetirement.finish({:error, reason})}}

  def handle_info({ref, result}, %{fetch_task: %{ref: ref}} = state) do
    Process.demonitor(ref, [:flush])
    {:noreply, finish_fetch(state, result)}
  end

  def handle_info({:DOWN, ref, :process, _pid, reason}, %{fetch_task: %{ref: ref}} = state) do
    {:noreply, finish_fetch(state, {:error, {:task_exit, reason}})}
  end

  # The gap-based re-convergence: deliveries are known to be dropped while the
  # repo is degraded, so re-list to re-establish the baseline. ModeRegistry
  # re-publishes this on every sweep while the repo stays degraded, so the
  # re-list is a coarse cadence that only runs during the outage itself.
  def handle_info({:webhook_degraded, repo}, state), do: {:noreply, maybe_relist(state, repo)}

  # The trailing edge: a resumed delivery proves the gap has closed, so re-list
  # once to recover everything that changed during the degraded window.
  def handle_info({:webhook_recovered, repo}, state), do: {:noreply, maybe_relist(state, repo)}

  # The divergence watermark (Aiur.GitHub.ViewStateSweep): a low-frequency head
  # check observed GitHub state newer than what the store holds, so a delivery
  # was dropped and the projection must re-list to re-converge.
  def handle_info({:view_state_diverged, repo}, state), do: {:noreply, maybe_relist(state, repo)}

  # A store change for the source's repository. Every `issues` delivery
  # deposits the issue body before publishing, and Aiur's own mutations write
  # through the same store, so the current body is already in local memory when
  # this runs — reconcile exactly that ticket, no listing.
  # The listing result already contains these issues and its hydrated blocker facts.
  def handle_info({:github_resource_changed, %{source: :open_ticket_listing}}, state), do: {:noreply, state}

  def handle_info({:github_resource_changed, %{key: {type, owner, repo, id}} = change}, state)
      when type in [:issue, :issue_labels] do
    if state.fetch_task do
      {:noreply, %{state | fetch_events: :queue.in({owner, repo, id, change}, state.fetch_events)}}
    else
      {:noreply, reconcile_issue(state, owner, repo, id, change)}
    end
  end

  def handle_info(_message, state), do: {:noreply, state}

  # The `:issue` and `:issue_labels` type subscriptions are repo-wide, so a
  # multi-repo fleet delivers other repos' issues here; only the source's own
  # repository is reconciled.
  defp reconcile_issue(%{repo: {owner, repo}} = state, owner, repo, id, change) do
    case change do
      # A deleted issue drops both its issue body and its label set; nothing
      # else publishes a change with no body held. The store's own retention
      # eviction is silent and never reaches here.
      %{data?: false} ->
        remove_ticket(state, id)

      _change ->
        case Access.data(Access.key(:issue, owner, repo, id)) do
          # A labels-only mutation can still name an issue whose body expired
          # or exceeded the shared store's bound.
          nil -> update_held_labels(state, id)
          _gh_issue -> apply_issue_change(state, id)
        end
    end
  end

  defp reconcile_issue(state, _owner, _repo, _id, _change), do: state

  defp apply_issue_change(%{repo: {owner, repo}} = state, id) do
    case Access.data(Access.key(:issue, owner, repo, id)) do
      nil ->
        remove_ticket(state, id)

      gh_issue ->
        cond do
          # GitHub serves pull requests from the issues endpoint; only a
          # `pull_request` key distinguishes them, and the Tickets panel is
          # about tickets.
          Fetch.pull_request?(gh_issue) -> remove_ticket(state, id)
          # Reconciliation files GraphQL's "OPEN"; deliveries file REST's "open".
          String.downcase(to_string(Map.get(gh_issue, "state"))) != "open" -> remove_ticket(state, id)
          true -> upsert_ticket(state, Issues.normalize_issue(gh_issue, owner, repo, state.label_prefix))
        end
    end
  end

  # The `:issue_labels` body is GitHub's own labels array; it lets a held
  # ticket's labels refresh even when the store holds no issue body for it.
  defp update_held_labels(%{repo: {owner, repo}} = state, id) do
    case Map.fetch(state.tickets, id) do
      {:ok, ticket} ->
        labels = label_names(Access.data(Access.key(:issue_labels, owner, repo, id)))

        %{state | tickets: Map.put(state.tickets, id, %{ticket | labels: labels})}
        |> apply_tickets()

      :error ->
        state
    end
  end

  defp label_names(labels) when is_list(labels) do
    Enum.map(labels, &String.downcase(Map.get(&1, "name") || ""))
  end

  defp label_names(_labels), do: []

  defp upsert_ticket(state, %Issue{} = issue) do
    ticket = Fetch.ticket(issue)

    %{state | tickets: Map.put(state.tickets, ticket.identifier, ticket)}
    |> apply_tickets()
  end

  defp remove_ticket(state, id) do
    if Map.has_key?(state.tickets, id) do
      %{state | tickets: Map.delete(state.tickets, id)}
      |> apply_tickets()
    else
      state
    end
  end

  # Rebuild the snapshot from the projection map. A store event that does not
  # change the projected content (an `:issue_labels` wake arriving after the
  # same delivery's `:issue` wake already applied it) neither bumps the
  # generation nor wakes subscribers.
  defp apply_tickets(state) do
    previous = state.snapshot
    state = rebuild_snapshot(state)
    if meaningful(previous) != meaningful(state.snapshot), do: broadcast(state)
    state
  end

  # -- snapshot plumbing ----------------------------------------------------

  defp apply_result(state, result) do
    previous = state.snapshot
    state = do_apply_result(state, result)
    if meaningful(previous) != meaningful(state.snapshot), do: broadcast(state)
    state
  end

  defp do_apply_result(state, {:ok, tickets, truncated?}) do
    %{state | tickets: Map.new(tickets, &{&1.identifier, &1}), truncated?: truncated?, baseline_ok?: true}
    |> rebuild_snapshot()
  end

  defp do_apply_result(state, :unsupported) do
    %{state | snapshot: %Snapshot{status: :unsupported}, tickets: %{}}
  end

  # A failed listing drops the baseline flag. The projection may now be missing
  # events the stream did not carry, so no subsequent store event may claim
  # `:available` again — that is exactly how "an empty list presented as fresh
  # truth" used to happen. Last-known-good content is retained and reported
  # `:stale` rather than being dressed up as current.
  defp do_apply_result(state, {:error, _reason}) do
    %{state | baseline_ok?: false}
    |> rebuild_snapshot()
  end

  # The projection map -> a snapshot. Status is decided by `snapshot_status/1`:
  # the map is maintained from the event stream, but only a successful listing
  # proves the map is complete, so a projection whose baseline has never landed
  # (or whose re-list failed) stays `:stale`/`:unavailable` no matter how many
  # store events arrive.
  defp rebuild_snapshot(state) do
    %{
      state
      | snapshot: %Snapshot{
          status: snapshot_status(state),
          generation: (state.snapshot.generation || 0) + 1,
          observed_at: now(state),
          truncated?: state.truncated?,
          tickets: state.tickets |> Map.values() |> Enum.sort_by(&sort_key/1)
        }
    }
  end

  # Only a successful listing establishes that the projection is complete.
  # Until one lands — or after one fails — the projection may be missing events
  # the stream never carried, so it reports `:stale` while it holds content and
  # `:unavailable` while it holds none.
  defp snapshot_status(%{baseline_ok?: true}), do: :available
  defp snapshot_status(%{baseline_ok?: false, tickets: tickets}) when map_size(tickets) > 0, do: :stale
  defp snapshot_status(%{baseline_ok?: false, fetch_attempted?: false, fetch_task: task}) when not is_nil(task), do: :loading
  defp snapshot_status(_state), do: :unavailable

  # Newest ticket first, with the identifier as a total-order tiebreak so the
  # table never reshuffles between two equally-numbered reads.
  defp sort_key(%{identifier: identifier}) do
    case Integer.parse(to_string(identifier)) do
      {number, ""} -> {0, -number, ""}
      _other -> {1, 0, to_string(identifier)}
    end
  end

  # Ignore observed_at/generation churn: only status or ticket changes warrant
  # waking subscribed LiveViews to reload. Descriptions are excluded on purpose
  # — an edited issue body changes what the panel *matches*, never what it
  # *shows*, and waking every dashboard for a checklist tick would make prose
  # churn on a planning-heavy repository indistinguishable from real work
  # arriving. The next real change carries the new excerpt along with it.
  defp meaningful(%Snapshot{status: status, tickets: tickets}) do
    {status, Enum.map(tickets, &Map.delete(&1, :body_excerpt))}
  end

  defp broadcast(state) do
    if Process.whereis(Aiur.PubSub) do
      # Only the generation travels: every subscriber uses it to decide whether
      # to reload and then reads the snapshot itself, so the full listing — now
      # carrying an excerpt per ticket — is not copied into each of them.
      payload = %{generation: state.snapshot.generation, status: state.snapshot.status}
      Phoenix.PubSub.broadcast(Aiur.PubSub, @topic, {:open_tickets_updated, payload})
    end

    :ok
  end

  defp now(state) do
    case state.now_fun.() do
      %DateTime{} = datetime -> datetime
      _other -> nil
    end
  end

  # -- subscriptions and delivery mode --------------------------------------

  defp subscribe_to_events do
    Access.subscribe(:issue)
    Access.subscribe(:issue_labels)
    ModeRegistry.subscribe()
    ModeRegistry.subscribe_recovered()
    ViewStateSweep.subscribe_diverged()
    :ok
  end

  defp maybe_relist(%{repo: {owner, repo}, fetch_task: fetch_task} = state, degraded_repo) do
    if String.downcase(degraded_repo) == "#{owner}/#{repo}" do
      if fetch_task, do: %{state | fetch_again?: true}, else: start_fetch(state, false)
    else
      state
    end
  end

  defp maybe_relist(state, _degraded_repo), do: state

  defp start_fetch(%{fetch_task: nil} = state, origin) do
    task = Task.async(fn -> Access.carry(origin, fn -> Fetch.fetch(state) end) end)
    state = %{state | fetch_task: task, fetch_started_at: System.monotonic_time(:millisecond), fetch_events: :queue.new()}
    maybe_mark_loading(state)
  end

  defp start_fetch(state, _origin), do: %{state | fetch_again?: true}

  defp finish_fetch(state, result) do
    duration_ms = max(0, System.monotonic_time(:millisecond) - (state.fetch_started_at || System.monotonic_time(:millisecond)))
    Logger.info("open_ticket_listing duration_ms=#{duration_ms} result=#{fetch_result_name(result)}")
    state = %{state | fetch_task: nil, fetch_started_at: nil, fetch_attempted?: true} |> apply_result(result)
    events = :queue.to_list(state.fetch_events)
    state = %{state | fetch_events: :queue.new()}
    state = Enum.reduce(events, state, fn {owner, repo, id, change}, acc -> reconcile_issue(acc, owner, repo, id, change) end)

    state = %{state | retirement: ReasonLabelRetirement.maybe_start(state.retirement, state.snapshot, state.label_prefix)}

    if state.fetch_again? do
      start_fetch(%{state | fetch_again?: false}, false)
    else
      Enum.each(state.fetch_waiters, &GenServer.reply(&1, state.snapshot))
      %{state | fetch_waiters: []}
    end
  end

  defp maybe_mark_loading(%{baseline_ok?: false, fetch_attempted?: false, tickets: tickets} = state) when map_size(tickets) == 0 do
    previous = state.snapshot
    snapshot = %{previous | status: :loading, generation: (previous.generation || 0) + 1, observed_at: now(state)}
    state = %{state | snapshot: snapshot}
    if meaningful(previous) != meaningful(snapshot), do: broadcast(state)
    state
  end

  defp maybe_mark_loading(state), do: state

  defp fetch_result_name({:ok, _tickets, _truncated?}), do: "ok"
  defp fetch_result_name(:unsupported), do: "unsupported"
  defp fetch_result_name({:error, _reason}), do: "error"

  defp resolve_repo(repo_fun) do
    case repo_fun.() do
      {:ok, {owner, repo}} when is_binary(owner) and is_binary(repo) -> {String.downcase(owner), String.downcase(repo)}
      _other -> nil
    end
  end

  # This listing is a GitHub REST call, so a Linear or in-memory tracker has no
  # such source. Reporting that as an outage would present a configuration fact
  # as a fault the operator could fix by retrying.
  defp github_tracker? do
    Aiur.Config.tracker_kind() == "github"
  rescue
    _error -> false
  catch
    _kind, _reason -> false
  end

  defp safe_label_prefix do
    Config.label_prefix()
  rescue
    _error -> "aiur"
  catch
    _kind, _reason -> "aiur"
  end
end
