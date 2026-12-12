defmodule Aiur.Orchestrator.Dispatcher.Selection do
  @moduledoc """
  Selects candidates for available slots. It owns the batch continuation and
  records the outcome at the worker start so skipped reasons reach the snapshot.
  """

  require Logger

  import Aiur.Orchestrator.PauseGuard, only: [effective_paused?: 1]

  alias Aiur.{Issue, Signal}
  alias Aiur.Orchestrator.{AuthorizationDecline, DependencyGate, DispatchBatch, DispatchCandidates, DispatchPolicy, MachineGrant, Slots, State, StatusReport, TrackerTasks}
  alias Aiur.Orchestrator.Dispatcher.{Candidates, Launch, RebaseRework}
  alias Aiur.Orchestrator.QueueShare, as: Share

  @recent_selections 10
  @selection_failure_limit 3
  @selection_cooldown_passes 3

  @spec choose(State.t(), [Issue.t()], keyword()) :: State.t()
  def choose(state, issues, opts) do
    active = DispatchPolicy.active_state_set()
    terminal = DispatchPolicy.terminal_state_set()
    state = %{state | dispatch_declines: Map.take(state.dispatch_declines, Enum.map(issues, & &1.id))}
    {candidates, held, deferred} = DispatchCandidates.partition(issues, terminal, Map.values(state.last_polled_issues))
    state = Candidates.hold_cached_dependencies(state, held, active, terminal)

    held_reasons = for issue <- held, do: {issue, Map.get(state.dispatch_declines, issue.id, :dependency)}
    skipped = Map.new(held_reasons ++ deferred, fn {issue, reason} -> {issue.id, {issue, reason}} end)

    batch = %{
      active: active,
      terminal: terminal,
      initial?: state.initial_dispatch_cycle == true,
      index: 0,
      skipped: skipped,
      retry: [],
      failed: MapSet.new(),
      population: Enum.reject(issues, &cooling_down?(state, &1)),
      ordered: candidates,
      excluded: MapSet.new(),
      share_retried: MapSet.new(),
      recounted?: false,
      generation: state.dispatch_cycle_started_at_ms,
      cycles: state.poll_cycles_completed
    }

    choose_in_order(state, candidates, opts, batch)
  end

  @doc false
  @spec observe_candidates(State.t(), [Issue.t()]) :: State.t()
  def observe_candidates(state, issues) do
    inputs = for issue <- issues, Map.has_key?(state.dispatch_selection_failures, issue.id), into: %{}, do: {issue.id, selection_input(issue)}
    {failures, ended} = Map.split_with(state.dispatch_selection_failures, fn {id, failure} -> Map.get(inputs, id) == failure.input end)
    Enum.each(ended, fn {_id, failure} -> resolve_selection_alert(failure, "The ticket status or its eligibility for dispatch changed.") end)
    %{state | dispatch_selection_failures: failures}
  end

  @doc false
  @spec first_ready_candidate(State.t(), [Issue.t()]) :: {State.t(), Issue.t() | nil}
  def first_ready_candidate(state, []), do: {state, nil}

  def first_ready_candidate(state, [issue | rest]) do
    case apply_cooldown(state, issue) do
      {state, :ready} -> {state, issue}
      {state, {:skip, _reason}} -> first_ready_candidate(state, rest)
    end
  end

  @doc false
  @spec cooling_down?(State.t(), Issue.t()) :: boolean()
  def cooling_down?(state, issue) do
    case Map.get(state.dispatch_selection_failures, issue.id) do
      %{input: input, skips_left: left} when left > 0 -> input == selection_input(issue)
      _ -> false
    end
  end

  @doc "Checks whether recovery would overtake a higher-priority dispatch attempt."
  @spec recovery_yields?(State.t(), Issue.t()) :: boolean()
  def recovery_yields?(state, issue) do
    higher_attempt_pending?(state, issue) or
      (TrackerTasks.running?(state, :dispatch_poll) and
         Enum.any?(state.last_polled_issues, fn {_id, waiting} ->
           higher_priority?(waiting, issue) and not cooling_down?(state, waiting) and DispatchPolicy.should_dispatch_issue?(DependencyGate.cached_issue(waiting), state)
         end))
  end

  @spec higher_attempt_pending?(State.t(), Issue.t()) :: boolean()
  def higher_attempt_pending?(state, issue), do: higher_pending_key(state, issue) != nil

  @doc "Applies a validated batch candidate after any higher-priority attempt that arrived during validation."
  @spec apply_in_priority_order(State.t(), Issue.t(), keyword(), (State.t(), keyword() -> State.t())) :: State.t()
  def apply_in_priority_order(state, issue, opts, apply) do
    with skipped when is_map(skipped) <- opts[:dispatch_skips],
         {_, _} = key <- higher_pending_key(state, issue) do
      await_higher_attempt(state, key, fn current, waiting, reason ->
        apply_in_priority_order(current, issue, Keyword.put(opts, :dispatch_skips, put_skip(skipped, waiting, reason)), apply)
      end)
    else
      _ -> apply.(state, opts)
    end
  end

  defp higher_pending_key(state, issue) do
    Enum.find_value(state.tracker_tasks, fn
      {_ref, %{key: {kind, id} = key}} when kind in [:dispatch, :dispatch_ownership, :rework_claim] ->
        pending = Map.get(state.last_polled_issues, id)
        if pending && higher_priority?(pending, issue), do: key

      _other ->
        nil
    end)
  end

  defp choose_in_order(%State{} = state, _issues, opts, _batch) when effective_paused?(state),
    do: DispatchBatch.finish(state, opts, nil)

  defp choose_in_order(state, [], opts, batch), do: finish_or_retry_shares(state, opts, batch)

  defp choose_in_order(state, [issue | rest] = remaining, opts, batch) do
    DispatchBatch.advance(state, remaining, opts, fn -> choose_ready_issue(state, issue, rest, opts, batch) end, fn current, resume_opts ->
      choose_in_order(current, remaining, resume_opts, batch)
    end)
  end

  defp finish_or_retry_shares(state, opts, %{recounted?: false, excluded: excluded} = batch) do
    if MapSet.size(excluded) > 0 and same_cycle?(state, batch) do
      population = Enum.reject(batch.population, &MapSet.member?(excluded, &1.id))
      yielded = Enum.filter(batch.ordered, &match?({_, :queue_share_yielded}, batch.skipped[&1.id]))
      ids = MapSet.new(yielded, & &1.id)
      Share.report(state, population, Keyword.put(opts, :share_recount_ids, ids))
      batch = %{batch | recounted?: true, share_retried: ids, retry: Enum.reject(batch.retry, &MapSet.member?(ids, &1.id))}
      choose_in_order(state, yielded, opts, batch)
    else
      DispatchBatch.finish(state, opts, nil)
    end
  end

  defp finish_or_retry_shares(state, opts, _batch), do: DispatchBatch.finish(state, opts, nil)

  defp same_cycle?(state, batch) do
    (state.poll_cycles_completed == batch.cycles and state.dispatch_cycle_started_at_ms == batch.generation) or
      (state.poll_cycles_completed == batch.cycles + 1 and is_nil(state.dispatch_cycle_started_at_ms))
  end

  defp choose_ready_issue(state, issue, rest, opts, batch) do
    case higher_pending_key(state, issue) do
      nil ->
        attempt(state, issue, rest, opts, batch)

      key ->
        await_higher_attempt(state, key, fn current, pending, reason ->
          choose_in_order(current, [issue | rest], opts, note_skip(batch, pending, reason))
        end)
    end
  end

  defp await_higher_attempt(state, {_kind, id} = key, continue) do
    pending = Map.fetch!(state.last_polled_issues, id)

    TrackerTasks.retain_completion(state, key, fn current, _result ->
      reason = unless Map.has_key?(current.running, id), do: Map.get(current.dispatch_declines, id)
      continue.(current, pending, reason)
    end)
  end

  defp attempt(state, issue, rest, opts, batch) do
    case apply_cooldown(state, issue) do
      {state, :ready} -> try_dispatch(state, issue, rest, opts, batch)
      {state, {:skip, reason}} -> choose_in_order(state, rest, opts, note_skip(batch, issue, {:selection_cooldown, reason}))
    end
  end

  defp apply_cooldown(state, issue) do
    input = selection_input(issue)

    case Map.get(state.dispatch_selection_failures, issue.id) do
      %{input: ^input, skips_left: left, reason: reason} = failure when left > 0 ->
        failures = Map.put(state.dispatch_selection_failures, issue.id, %{failure | skips_left: left - 1})
        {%{state | dispatch_selection_failures: failures}, {:skip, reason}}

      _ ->
        {state, :ready}
    end
  end

  defp try_dispatch(state, issue, rest, opts, batch) do
    {state, decision} = Launch.recover_orphaned_claim(state, issue, batch.active, batch.terminal)

    case decision do
      :dispatch ->
        was_claimed? = MapSet.member?(state.claimed, issue.id)
        completion = &after_validation(&1, issue, rest, opts, batch, was_claimed?)
        dispatch_opts = Keyword.merge(opts, dispatch_result_fun: completion, dispatch_skips: batch.skipped)
        Candidates.start_dispatch_validation(state, issue, nil, nil, dispatch_opts)

      {:skip, reason} ->
        next = Candidates.maybe_emit_dispatch_decline(state, issue, reason)
        choose_in_order(next, rest, opts, note_skip(batch, issue, AuthorizationDecline.attach(reason, issue)))
    end
  end

  defp after_validation(state, issue, rest, opts, batch, was_claimed?) do
    key = {:rework_claim, issue.id}

    if TrackerTasks.running?(state, key) do
      TrackerTasks.retain_completion(state, key, fn current, _result -> after_attempt(current, issue, rest, opts, batch, was_claimed?) end)
    else
      after_attempt(state, issue, rest, opts, batch, was_claimed?)
    end
  end

  defp after_attempt(state, issue, rest, opts, batch, was_claimed?) do
    if Map.has_key?(state.running, issue.id) do
      batch = if was_claimed?, do: batch, else: schedule_startup_todo_alert(state, issue, batch)
      {retry, skipped} = next_slot(state, batch)
      choose_in_order(state, retry ++ rest, opts, %{batch | skipped: Map.delete(skipped, issue.id), retry: []})
    else
      reason = Map.get(state.dispatch_declines, issue.id) || get_in(state.retry_attempts, [issue.id, :delay_type]) || :unknown
      {state, batch} = record_failed_selection(state, issue, reason, batch)
      choose_in_order(state, rest, opts, batch)
    end
  end

  # A normal share wait is not a failed worker start or a reason to cool down demand.
  defp record_failed_selection(state, issue, reason, batch)
       when reason in [:queue_share_full, :queue_share_group_full, :queue_share_yielded, :queue_share_broker_timeout],
       do: {state, note_skip(batch, issue, reason)}

  defp record_failed_selection(state, issue, reason, batch) do
    batch = if locally_ineligible?(reason), do: %{batch | excluded: MapSet.put(batch.excluded, issue.id)}, else: batch

    if MapSet.member?(batch.failed, issue.id) do
      {state, note_skip(batch, issue, reason)}
    else
      prior = Map.get(state.dispatch_selection_failures, issue.id)
      count = if prior, do: prior.count + 1, else: 1
      if count == @selection_failure_limit, do: emit_selection_stalled(issue, reason)

      skips_left = if count >= @selection_failure_limit, do: @selection_cooldown_passes, else: 0
      failure = %{identifier: issue.identifier, input: selection_input(issue), count: count, skips_left: skips_left, reason: reason}
      state = %{state | dispatch_selection_failures: Map.put(state.dispatch_selection_failures, issue.id, failure)}
      batch = %{batch | failed: MapSet.put(batch.failed, issue.id)}
      skip = if skips_left > 0, do: {:selection_cooldown, reason}, else: reason
      {state, note_skip(batch, issue, skip)}
    end
  end

  defp locally_ineligible?(reason) when reason in [:instance_not_owner, :ownership_not_owner], do: true
  defp locally_ineligible?({:placement, {reason, _}}) when reason in [:requirements_not_met, :no_eligible_gateway], do: true
  defp locally_ineligible?(_reason), do: false

  defp selection_input(issue), do: {issue.state, Enum.sort(issue.labels)}

  defp emit_selection_stalled(issue, reason) do
    Signal.agent_alert(
      selection_alert_topic(issue.identifier),
      "Ticket #{issue.identifier} was selected #{@selection_failure_limit} times without starting.",
      issue: issue.identifier,
      reason: "Last decline: #{AuthorizationDecline.render(reason)}. Observed state: #{issue.state}.",
      needs_attention: true,
      severity: "warning",
      event_source: :system
    )
  end

  defp resolve_selection_alert(%{count: count, identifier: identifier}, reason) when count >= @selection_failure_limit do
    Signal.agent_alert(selection_alert_topic(identifier) <> ".resolved", "Dispatch selection hold cleared for #{identifier}.",
      issue: identifier,
      reason: reason,
      needs_attention: false,
      event_source: :system
    )
  end

  defp resolve_selection_alert(_failure, _reason), do: :ok

  defp selection_alert_topic(identifier), do: "ticket.#{identifier}.agent.attention.dispatch-selection-stalled"

  defp note_skip(batch, _issue, nil), do: batch
  defp note_skip(batch, issue, :already_running), do: %{batch | skipped: Map.delete(batch.skipped, issue.id)}

  defp note_skip(batch, issue, reason) do
    retried = reason == :queue_share_yielded and MapSet.member?(batch.share_retried, issue.id)
    retry = if retry_next_slot?(reason) and not retried, do: [issue | batch.retry], else: batch.retry
    %{batch | skipped: put_skip(batch.skipped, issue, reason), retry: retry}
  end

  defp put_skip(skipped, _issue, nil), do: skipped
  defp put_skip(skipped, issue, reason), do: Map.put(skipped, issue.id, {issue, reason})

  # Try transient declines once again after a successful start opens the
  # next selection. Explicit retry timers and dependency holds keep their gates.
  defp next_slot(state, batch) do
    retry = if Slots.available_slots(state) > 0, do: Enum.reverse(batch.retry), else: []
    {retry, Map.drop(batch.skipped, Enum.map(retry, & &1.id))}
  end

  defp retry_next_slot?({kind, _reason}) when kind in [:capacity_denied, :capacity_held, :machine_grant], do: true

  defp retry_next_slot?(reason),
    do:
      reason in [
        :higher_priority_pending,
        :github_budget_hold,
        :tracker_revalidation_failed,
        :dependency_hydration_failed,
        :shared_lease_unavailable,
        :shared_lease_held,
        :worker_capacity,
        :queue_share_full,
        :queue_share_group_full,
        :queue_share_yielded,
        :queue_share_broker_timeout,
        :instance_ownership_unavailable
      ]

  @doc "Obtains the machine grant and records the result of an automatic start."
  @spec start_with_grant(State.t(), Issue.t(), keyword(), (-> State.t())) :: State.t()
  def start_with_grant(state, %Issue{} = issue, opts, start) do
    case Share.acquire(issue, state, opts) do
      :ok -> start_with_machine_grant(state, issue, opts, start)
      {:error, reason} -> Candidates.emit_dispatch_attempt_decline(state, issue, reason, false)
    end
  end

  defp start_with_machine_grant(state, %Issue{id: id} = issue, opts, start) do
    ordered_locally? = Keyword.has_key?(opts, :dispatch_skips) or opts[:automatic_recovery] == true

    case MachineGrant.acquire(id, MachineGrant.feature(issue), ordered_locally?) do
      :ok ->
        case start.() do
          %{running: %{^id => entry}} = next ->
            next = next |> note_rebase_start(entry, issue) |> record_start(issue, opts)
            :ok = Share.sync(next)
            next

          next ->
            :ok = Share.sync(next)
            next
        end

      {:error, reason} ->
        :ok = Share.sync(state)
        Candidates.emit_dispatch_attempt_decline(state, issue, {:machine_grant, reason}, false)
    end
  end

  # A failed reactivation leaves its parked entry in `running` with no worker.
  defp note_rebase_start(state, %{pid: pid}, issue) when is_pid(pid), do: RebaseRework.started(state, issue)
  defp note_rebase_start(state, _entry, _issue), do: state

  defp record_start(state, chosen, opts) do
    {failure, failures} = Map.pop(state.dispatch_selection_failures, chosen.id)
    resolve_selection_alert(failure, "The ticket started a worker.")
    state = %{state | dispatch_selection_failures: failures}

    cond do
      skipped = opts[:dispatch_skips] ->
        record_selection(state, chosen, Map.values(skipped))

      opts[:automatic_recovery] == true ->
        skipped = for {id, issue} <- state.last_polled_issues, reason = Map.get(state.dispatch_declines, id), do: {issue, reason}
        record_selection(state, chosen, skipped)

      true ->
        state
    end
  end

  defp record_selection(state, chosen, skipped) do
    skipped =
      for {issue, reason} <- skipped, higher_priority?(issue, chosen), not Map.has_key?(state.running, issue.id) do
        %{ticket: issue.identifier, reason: AuthorizationDecline.render(reason)}
      end

    entry = %{chosen: chosen.identifier, skipped: Enum.sort_by(skipped, & &1.ticket), at: state.running[chosen.id].started_at}
    Logger.info("orchestrator.dispatch selection=#{inspect(entry, limit: :infinity)}")
    next = %{state | dispatch_selections: Enum.take([entry | state.dispatch_selections], @recent_selections)}
    if next.snapshot_ready? and next.candidate_snapshot_fresh?, do: StatusReport.publish_snapshot(next)
    next
  end

  defp higher_priority?(issue, other), do: attempt_rank(issue) < attempt_rank(other)
  defp attempt_rank(issue), do: {RebaseRework.rank(issue), DispatchPolicy.priority_rank(issue.priority)}

  defp schedule_startup_todo_alert(state, issue, %{initial?: true} = batch) do
    if DispatchPolicy.normalize_issue_state(issue.state) == "todo" do
      worker_host = State.WorkerHost.running_worker_host(state, issue.id)
      topic = "ticket.#{issue.identifier}.issue.label.added.agent.todo"
      Process.send_after(self(), {:emit_system_alert, topic, issue, worker_host}, batch.index * 1_000)
      %{batch | index: batch.index + 1}
    else
      batch
    end
  end

  defp schedule_startup_todo_alert(_state, _issue, batch), do: batch
end
