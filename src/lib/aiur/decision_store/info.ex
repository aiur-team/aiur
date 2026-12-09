defmodule Aiur.DecisionStore.Info do
  @moduledoc false

  require Logger

  alias Aiur.Decision
  alias Aiur.DecisionDispatchTasks
  alias Aiur.DecisionPubSub
  alias Aiur.DecisionStore.CorrectiveOverrides
  alias Aiur.DecisionStore.OverrideMerges
  alias Aiur.DecisionStore.OverridePushes

  alias Aiur.DecisionStore.Answers
  alias Aiur.DecisionStore.AppendRecovery
  alias Aiur.DecisionStore.Audit
  alias Aiur.DecisionStore.Boot
  alias Aiur.DecisionStore.CorrectiveOverrides
  alias Aiur.DecisionStore.CorruptionAttention
  alias Aiur.DecisionStore.Dispatch
  alias Aiur.DecisionStore.FailureAttention
  alias Aiur.DecisionStore.OverrideMerges
  alias Aiur.DecisionStore.OverridePushes
  alias Aiur.DecisionStore.Persistence
  alias Aiur.DecisionStore.Settlement

  @spec handle_info(term(), term()) :: term()
  def handle_info(:reconcile_override_pushes, state) do
    if state.writable?, do: OverridePushes.reconcile(state)
    state = CorrectiveOverrides.reconcile(state)
    if state.writable?, do: reconcile_late_answers(state)
    timer = Process.send_after(self(), :reconcile_override_pushes, 30_000)
    {:noreply, %{state | override_reconcile_timer: timer}}
  end

  def handle_info(:reconcile_corrective_overrides, state),
    do: {:noreply, CorrectiveOverrides.reconcile(state)}

  def handle_info({:corrective_override_result, correlation, result}, state),
    do: {:noreply, CorrectiveOverrides.settle(state, correlation, result)}

  def handle_info({:event, event}, state) do
    if state.writable?, do: {:noreply, OverridePushes.ingest(state, event)}, else: {:noreply, state}
  end

  def handle_info({:override_ticket_merged, identifier}, state) do
    if state.writable?, do: {:noreply, CorrectiveOverrides.merge_observed(state, identifier)}, else: {:noreply, state}
  end

  def handle_info({:override_merge_observed, candidates, pr}, state) do
    if state.writable?,
      do: {:noreply, OverrideMerges.settle(state, candidates, pr)},
      else: {:noreply, state}
  end

  def handle_info({:override_push_observed, candidates, sha, ref, at, pr}, state) do
    if state.writable?,
      do: {:noreply, OverridePushes.settle(state, candidates, sha, ref, at, pr)},
      else: {:noreply, state}
  end

  def handle_info({:reconcile_late_answer_corrective, action_id}, state),
    do: {:noreply, reconcile_late_answer_corrective(state, action_id)}

  def handle_info({:late_answer_corrective_result, correlation, result}, state) do
    state =
      if Map.get(state.late_answer_corrective_jobs, correlation.action_id) == correlation.job_id,
        do: %{state | late_answer_corrective_jobs: Map.delete(state.late_answer_corrective_jobs, correlation.action_id)},
        else: state

    case result do
      {:error, reason} -> Logger.warning("late answer corrective ticket failed action=#{correlation.action_id} reason=#{inspect(reason)}")
      _created_or_existing -> :ok
    end

    {:noreply, state}
  end

  def handle_info(:repair_decision_projection, state) do
    if state.projection_retry, do: Process.cancel_timer(state.projection_retry)
    {:noreply, Persistence.repair_projection(%{state | projection_retry: nil})}
  end

  def handle_info(:decision_projection_recovered, state), do: Boot.handle_continue(:schedule_reconciliation, state)

  def handle_info({:decision_store_corruption_attention, token}, state),
    do: {:noreply, CorruptionAttention.report(state, token)}

  def handle_info({:answer_comment_published, decision_id, action_id}, state) do
    {:noreply, Answers.handle_ticket_comment_published(decision_id, action_id, state)}
  end

  def handle_info({:retry_executor_request_notification, decision_id, version, attempt}, state) do
    case Map.get(state.current, decision_id) do
      %Decision{version: ^version, decision_status: status} = decision when status in [:open, :deferred] ->
        Audit.notify_requested_executor(decision, state, :executor_request_reconciler, attempt)

      _terminal_or_replaced ->
        :ok
    end

    {:noreply, state}
  end

  def handle_info(message, %{writable?: false} = state)
      when is_tuple(message) and
             elem(message, 0) in [
               :dispatch_action,
               :reconcile_queue_action,
               :reconcile_lifecycle_append,
               :reconcile_dispatches,
               :dispatch_result,
               :project_revision_follow_up,
               :resolve_revision_follow_up
             ] do
    {:noreply, %{state | held_journal_work: [message | state.held_journal_work]}}
  end

  def handle_info({:reconcile_dispatches, fences}, state) do
    {next_state, dispatched} =
      Enum.reduce(fences, {state, []}, &Dispatch.reconcile_scheduled_decision/2)

    DecisionPubSub.broadcast_dispatches_reconciled(self(), length(fences), Enum.reverse(dispatched))

    {:noreply, next_state}
  end

  def handle_info({:dispatch_action, fence, retry_failed?} = message, state) do
    {:noreply,
     Dispatch.with_decision_dispatch_monitor(state, message, fn monitored_state ->
       Dispatch.maybe_start_dispatch(monitored_state, fence, retry_failed?)
     end)}
  end

  def handle_info({:reconcile_queue_action, fence} = message, state) do
    {:noreply,
     Dispatch.with_decision_dispatch_monitor(state, message, fn monitored_state ->
       Dispatch.maybe_start_dispatch(monitored_state, fence, false, :reconcile_queue)
     end)}
  end

  def handle_info({:retry_follow_up_append, key}, state) do
    {:noreply, AppendRecovery.retry_pending_follow_up(state, key)}
  end

  def handle_info({:reconcile_lifecycle_append, fence, action_id} = message, state) do
    {:noreply,
     Dispatch.with_decision_dispatch_monitor(state, message, fn monitored_state ->
       Dispatch.maybe_reconcile_lifecycle_append(monitored_state, fence, action_id)
     end)}
  end

  def handle_info(
        {:dispatch_result, %{decision_id: decision_id, action_id: action_id, attempt_id: attempt_id} = correlation, result},
        state
      ) do
    case Dispatch.take_matching_dispatch(state, correlation) do
      {:ok, state} ->
        if Dispatch.target_current?(state, correlation) do
          state = Settlement.settle_dispatch(state, decision_id, action_id, attempt_id, result)
          {:noreply, Dispatch.maybe_schedule_superseding_dispatch(state, decision_id, action_id)}
        else
          {:noreply, Dispatch.maybe_schedule_current(state, decision_id)}
        end

      :stale ->
        {:noreply, state}
    end
  end

  def handle_info(
        {:DOWN, ref, :process, pid, _reason},
        %{decision_dispatch_monitor_ref: ref, decision_dispatch_monitor_pid: pid} = state
      ) do
    interrupted = Map.values(state.dispatching)

    state =
      state
      |> Map.merge(%{
        dispatching: %{},
        corrective_override_jobs: %{},
        decision_dispatch_monitor_pid: nil,
        decision_dispatch_monitor_ref: nil,
        decision_dispatch_monitor_reconcile?: true
      })
      |> Dispatch.fail_interrupted_dispatches(interrupted, :decision_dispatch_coordinator_exit)
      |> Dispatch.schedule_decision_dispatch_monitor()

    {:noreply, state}
  end

  def handle_info(:monitor_decision_dispatch_tasks, state) do
    {:noreply, Dispatch.monitor_decision_dispatch_tasks(%{state | decision_dispatch_monitor_timer: nil})}
  end

  def handle_info({:failure_attention_reprojection_complete, result, failed}, state) do
    state = FailureAttention.complete_failure_attention_reprojection(state, result, failed)
    Logger.debug("aiur_decision_store phase=failure_attention_reprojection_complete count=#{length(failed)}")
    Enum.each(state.failure_attention_reprojection_waiters, &GenServer.reply(&1, :ok))

    {:noreply, %{state | failure_attention_reprojection_pending?: false, failure_attention_reprojection_waiters: []}}
  end

  def handle_info({:project_revision_follow_up, decision_id, action_id}, state) do
    {:noreply, Dispatch.start_revision_follow_up_task(state, :project, decision_id, action_id)}
  end

  def handle_info({:resolve_revision_follow_up, decision_id, action_id}, state) do
    {:noreply, Dispatch.start_revision_follow_up_task(state, :resolve, decision_id, action_id)}
  end

  def handle_info({:revision_follow_up_result, operation, decision_id, action_id, :ok}, state) do
    {:noreply, Dispatch.clear_revision_follow_up_inflight(state, operation, {decision_id, action_id})}
  end

  def handle_info({:revision_follow_up_result, operation, decision_id, action_id, {:error, reason}}, state) do
    key = {decision_id, action_id}

    if Dispatch.retry_revision_follow_up?(state, operation, decision_id, action_id) do
      Logger.warning(
        "aiur_decision_store phase=revision_follow_up_#{operation}_failed " <>
          "decision_id=#{decision_id} action_id=#{action_id} reason=#{inspect(reason)}"
      )

      message = Dispatch.revision_follow_up_message(operation, decision_id, action_id)
      Process.send_after(self(), message, state.reconcile_delay_ms)
      {:noreply, state}
    else
      {:noreply, Dispatch.clear_revision_follow_up_inflight(state, operation, key)}
    end
  end

  defp reconcile_late_answer_corrective(state, action_id) do
    with %Decision{blocking: false, default_applied: %{option_id: _default}, answer: answer} = decision <- find_differing_answer(state.current, action_id),
         %{pr: %{merged?: true, number: number, merge_commit_sha: sha} = pr} when is_integer(number) and is_binary(sha) <- state.override_context_reader.(decision.ticket.identifier),
         false <- Map.has_key?(state.late_answer_corrective_jobs, action_id) do
      owner = self()
      correlation = %{action_id: action_id, decision_id: decision.decision_id, job_id: make_ref()}
      operation = fn -> find_or_create_late_answer(state, answer, decision, pr, number, sha) end

      callback = fn key, result -> send(owner, {:late_answer_corrective_result, key, result}) end

      case DecisionDispatchTasks.enqueue(decision.ticket.identifier, correlation, operation, callback, state.decision_dispatch_tasks, owner: owner) do
        :pending -> %{state | late_answer_corrective_jobs: Map.put(state.late_answer_corrective_jobs, action_id, correlation.job_id)}
        _error -> state
      end
    else
      _not_eligible -> state
    end
  end

  defp find_differing_answer(current, action_id) do
    Enum.find_value(current, fn
      {_id, %Decision{default_applied: %{option_id: default}, answer: %{action_id: ^action_id, selected_option_id: selected}} = decision}
      when is_binary(selected) and selected != default ->
        decision

      {_id, %Decision{default_applied: %{option_id: _default}, answer: %{action_id: ^action_id, selected_option_id: nil, custom_response: response}} = decision}
      when is_binary(response) and response != "" ->
        decision

      _other ->
        nil
    end)
  end

  defp reconcile_late_answers(state) do
    state.current
    |> Map.values()
    |> Enum.reduce(state, fn
      %Decision{answer: %{action_id: action_id}}, acc when is_binary(action_id) ->
        reconcile_late_answer_corrective(acc, action_id)

      _decision, acc ->
        acc
    end)
  end

  defp find_or_create_late_answer(state, answer, decision, pr, number, sha) do
    case state.late_answer_corrective_find.(answer, []) do
      {:ok, existing} when is_map(existing) -> {:ok, existing}
      {:ok, nil} -> state.late_answer_corrective_reconciler.(decision, answer, Map.merge(pr, %{number: number, merge_commit_sha: sha}), [])
      {:error, _reason} = error -> error
    end
  end
end
