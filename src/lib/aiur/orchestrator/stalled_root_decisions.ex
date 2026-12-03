defmodule Aiur.Orchestrator.StalledRootDecisions do
  @moduledoc "Records one recovery Command for each stalled prerequisite."

  require Logger

  alias Aiur.{Config, DecisionStore, DispatchBudgetStore, Issue}
  alias Aiur.Orchestrator.Dispatcher.Budgets
  alias Aiur.Orchestrator.DispatchPolicy
  alias Aiur.Orchestrator.OverrideStore
  alias Aiur.Orchestrator.StalledRootOptimistic
  alias Aiur.Orchestrator.State
  alias Aiur.Orchestrator.TrackerTasks

  @kind "stalled_root"

  @options [
    %{id: "retry", label: "Retry", description: "Record a retry plan. Restore dispatchability and retry through the existing controls. For a lifetime latch, reset its dispatch budget first."},
    %{id: "replan", label: "Re-plan", description: "Revise the root and its prerequisites so the held tickets have a viable path."},
    %{id: "split", label: "Split", description: "Move the blocking work into smaller tickets and update the dependency links."},
    %{id: "remove_edge", label: "Remove edge", description: "Remove a dependency link after confirming the dependent can proceed independently."},
    %{id: "close", label: "Close", description: "Close the root if the work is obsolete and reconcile its dependent tickets."}
  ]

  @spec observe(State.t(), [map()], [Issue.t()], map(), keyword()) :: State.t()
  def observe(state, roots, issues, evidence, opts) do
    if TrackerTasks.running?(state, :stalled_root_decisions) do
      state
    else
      store = Keyword.get(opts, :decision_store, DecisionStore)
      TrackerTasks.run(state, :stalled_root_decisions, fn -> reconcile(state, roots, issues, evidence, opts, store) end, fn current, _ -> current end)
    end
  end

  defp reconcile(state, native_roots, issues, evidence, opts, store) do
    {roots, optimistic_known?} =
      case StalledRootOptimistic.roots(state, issues, opts) do
        {:ok, optimistic_roots} -> {merge_roots(native_roots, optimistic_roots), true}
        {:error, _reason} -> {native_roots, false}
      end

    by_id = Map.new(issues, &{&1.id, &1})
    counted = Enum.filter(roots, &(&1.held_count > 0))
    stalled = stalled_roots(state, counted ++ uncounted_latches(state, counted, by_id), by_id)
    Enum.each(stalled, fn {root, reason} -> submit(root, reason, store) end)

    if optimistic_known?, do: withdraw_recovered(OverrideStore.list(store), state, roots, stalled, issues, evidence, store)
  catch
    :exit, reason -> Logger.warning("Stalled-root Command sweep failed: #{inspect(reason)}")
  end

  defp merge_roots(native, optimistic) do
    native
    |> Map.new(&{&1.key, &1})
    |> Map.merge(Map.new(optimistic, &{&1.key, &1}), fn _key, root, park ->
      ids = MapSet.union(root.dependent_ids, park.dependent_ids)
      primary = if park.recovery_pending?, do: Map.put(root, :recovery_pending?, true), else: park
      %{primary | dependent_ids: ids, held_count: MapSet.size(ids), feature_tickets: root.feature_tickets}
    end)
    |> Map.values()
  end

  defp stalled_roots(state, roots, by_id) do
    for root <- roots,
        reason = stall_reason(state, root, local_issue(root, by_id)),
        do: {root, reason}
  end

  defp local_issue(%{cross_repo?: true}, _by_id), do: nil
  defp local_issue(root, by_id), do: Map.get(by_id, root.id)

  defp withdraw_recovered({:error, reason}, _state, _roots, _stalled, _issues, _evidence, _store),
    do: Logger.warning("Stalled-root Command sweep failed: #{inspect(reason)}")

  defp withdraw_recovered({:ok, decisions}, state, roots, stalled, issues, evidence, store) do
    held = MapSet.new(roots, &source_id(&1.key))
    active = MapSet.new(stalled, fn {root, _reason} -> source_id(root.key) end)
    active = Enum.reduce(roots, active, fn root, acc -> if root[:recovery_pending?], do: MapSet.put(acc, source_id(root.key)), else: acc end)
    released = MapSet.new(evidence.released_keys, &source_id/1)
    healthy = MapSet.new(Enum.filter(roots, &healthy_held_root?/1), &source_id(&1.key))
    by_identifier = Map.new(issues, &{&1.identifier, &1})
    evidence = %{held: held, released: released, healthy: healthy, complete?: evidence.complete?}

    for %{kind: @kind, source_id: "stalled-root:" <> _} = decision <- decisions,
        not decision.stalled_root_recovered?,
        not MapSet.member?(active, decision.source_id),
        recovered?(decision, state, by_identifier, evidence) do
      payload = Map.take(decision, [:source_id, :kind, :blocking, :question, :options])
      save(payload, decision.ticket, :recover, store)
    end
  end

  defp recovered?(decision, state, by_identifier, evidence) do
    id = decision.source_id
    issue = Map.get(by_identifier, decision.ticket.identifier)

    confirmed_issue_recovery?(state, issue, id) or
      MapSet.member?(evidence.healthy, id) or
      (not MapSet.member?(evidence.held, id) and (evidence.complete? or MapSet.member?(evidence.released, id)) and not persisted_latch?(issue))
  end

  defp confirmed_issue_recovery?(state, %Issue{} = issue, id) do
    source_id(root_key(issue)) == id and
      (DispatchPolicy.terminal_issue_state?(issue.state, DispatchPolicy.terminal_state_set()) or healthy_issue?(state, issue))
  end

  defp confirmed_issue_recovery?(_state, _issue, _id), do: false

  defp healthy_issue?(state, issue) do
    status = DispatchPolicy.state_slug(issue.state)

    (healthy_transition?(status) or recovery_in_flight?(state, issue.id)) and
      not triage_label?(issue.labels) and not issue.parked and not issue.paused and not persisted_latch?(issue)
  end

  defp healthy_held_root?(root) do
    root.held_count > 0 and healthy_transition?(DispatchPolicy.state_slug(root.state)) and not triage_label?(root.labels)
  end

  defp healthy_transition?(status), do: status in ~w(todo in-progress rework human-review merging)

  defp persisted_latch?(%Issue{} = issue) do
    cap = Config.agent_max_dispatches_per_ticket()
    cap > 0 and match?({:ok, count} when count >= cap, DispatchBudgetStore.lifetime(issue.id))
  end

  defp persisted_latch?(_issue), do: false

  @spec lifetime_latched(State.t(), Issue.t()) :: State.t()
  def lifetime_latched(state, issue) do
    root = Enum.find(state.feature_supply[:held_roots] || [], &(&1.id == issue.id and not &1.cross_repo?))

    root = if root && root.held_count > 0, do: root, else: uncounted_root(issue)

    TrackerTasks.chain(state, :stalled_root_decisions, fn -> submit(root, :lifetime_latch, DecisionStore) end, fn current, _ -> current end)
  end

  defp uncounted_latches(state, roots, by_id) do
    counted = roots |> Enum.reject(& &1.cross_repo?) |> MapSet.new(& &1.id)

    for {id, %{tripped: :lifetime}} <- Budgets.thrash_budget(state),
        issue = by_id[id],
        not DispatchPolicy.terminal_issue_state?(issue.state, DispatchPolicy.terminal_state_set()),
        not MapSet.member?(counted, id),
        do: uncounted_root(issue)
  end

  defp uncounted_root(issue) do
    %{id: issue.id, key: root_key(issue), identifier: issue.identifier, url: issue.url, held_count: nil, cross_repo?: false}
  end

  @spec root_key(map()) :: {String.t() | nil, String.t()}
  def root_key(%{id: id} = root) do
    {Map.get(root, :repository) || repository_from_url(Map.get(root, :url)), id}
  end

  defp repository_from_url(url) when is_binary(url) do
    case URI.parse(url) do
      %URI{host: "github.com", path: path} when is_binary(path) ->
        case String.split(path, "/", trim: true) do
          [owner, repo, "issues", _number] -> String.downcase("#{owner}/#{repo}")
          _ -> nil
        end

      _ ->
        nil
    end
  end

  defp repository_from_url(_), do: nil

  defp stall_reason(_state, %{optimistic_park?: true, recovery_pending?: true}, _issue), do: nil
  defp stall_reason(_state, %{optimistic_park?: true}, _issue), do: :optimistic_park
  defp stall_reason(_state, %{cross_repo?: true}, _issue), do: :cross_repo

  defp stall_reason(state, root, nil), do: local_stall_reason(state, root, root.state, root.labels)
  defp stall_reason(state, root, issue), do: local_stall_reason(state, root, issue.state, issue.labels)

  defp local_stall_reason(state, root, tracker_state, labels) do
    status = DispatchPolicy.state_slug(tracker_state)

    cond do
      get_in(Budgets.thrash_budget(state), [root.id, :tripped]) == :lifetime -> :lifetime_latch
      recovery_in_flight?(state, root.id) -> nil
      status == "error" -> :error
      status == "needs-triage" or triage_label?(labels) -> :needs_triage
      stalled_draft?(state, root, status) -> :draft
      true -> nil
    end
  end

  defp triage_label?(labels), do: "needs-triage" in (labels || [])

  defp recovery_in_flight?(state, id) do
    State.live_active_running_entry?(state.running[id]) or Map.has_key?(state.auto_resume, id) or Map.has_key?(state.retry_attempts, id)
  end

  defp stalled_draft?(state, root, status) do
    (status == "draft" and root.pr_state != "open") or
      (status == "ci-wait" and MapSet.member?(state.ci_lifecycle[:ci_wait_draft_alerts] || MapSet.new(), root.identifier))
  end

  defp submit(root, reason, store) do
    payload = %{
      source_id: source_id(root.key),
      kind: @kind,
      blocking: false,
      urgency: :high,
      question: "How should #{root.identifier} recover?",
      context: %{short_summary: "#{describe(reason)} #{impact(root.held_count)}"},
      options: @options,
      recommendation: %{option_id: "replan", reason: "Check the cause and give the root a viable next transition."},
      consequence_of_delay: "The dependency remains in place until recovery or a tracker change. Record the plan here and apply it through the existing controls."
    }

    save(payload, Map.take(root, [:identifier, :url]), if(root.held_count, do: :update, else: :create), store)
  end

  defp save(payload, ticket, mode, store) do
    case OverrideStore.request(payload, [ticket: ticket, reconcile_stalled_root: mode], store) do
      {:ok, _} -> :ok
      {:error, reason} -> Logger.warning("Stalled-root Command could not be saved for #{ticket.identifier}: #{inspect(reason)}")
    end
  end

  defp impact(nil), do: "Dependent count is unavailable."
  defp impact(count), do: "Holds #{count} dependent ticket(s)."

  defp source_id(key) do
    encoded = key |> :erlang.term_to_binary() |> then(&:crypto.hash(:sha256, &1)) |> Base.encode16(case: :lower)
    "stalled-root:" <> encoded
  end

  defp describe(:lifetime_latch), do: "The root reached its lifetime dispatch limit."
  defp describe(:error), do: "The root is in error with no scheduled recovery."
  defp describe(:needs_triage), do: "The root is parked for triage."
  defp describe(:cross_repo), do: "The root is in another repository and cannot progress in this run."
  defp describe(:optimistic_park), do: "The prerequisite merged and its optimistic dependents remain parked without a recovery in flight."
  defp describe(:draft), do: "The root is waiting without a viable pull request handoff."
end
