defmodule Aiur.Orchestrator.LifecycleFenceExpiry do
  @moduledoc "Bounds provider-delivery fences without discarding their queued input."

  require Logger

  alias Aiur.{AgentQueueItem, AgentQueueStore, Signal}
  alias Aiur.Orchestrator.{LifecycleFence, RetryEngine, State}

  @timeout_seconds 120

  @spec reconcile(State.t(), DateTime.t()) :: State.t()
  def reconcile(%State{} = state, now \\ DateTime.utc_now()) do
    Enum.reduce(state.running, state, fn {issue_id, entry}, current ->
      reconcile_entry(current, issue_id, entry, now)
    end)
  end

  defp reconcile_entry(state, issue_id, entry, now) do
    case LifecycleFence.fence_for_entry(entry) do
      %{opened_at: %DateTime{} = opened_at} = fence ->
        if inactive_provider?(entry) and DateTime.diff(now, opened_at, :second) >= @timeout_seconds,
          do: state |> release(issue_id, entry, fence) |> retire_lost_worker(issue_id, entry),
          else: state

      _ ->
        state
    end
  end

  defp inactive_provider?(entry) do
    pid = Map.get(entry, :pid)
    State.completed_running_entry?(entry) or (is_pid(pid) and not Process.alive?(pid)) or lost_worker?(entry)
  end

  # Active with no worker pid or turn, e.g. lost in a daemon restart: no DOWN will ever arrive.
  defp lost_worker?(entry), do: State.active_running_entry?(entry) and is_nil(Map.get(entry, :pid)) and not State.live_worker?(entry)

  # Retire it like an abnormal exit so the retry redispatches with the restored input first.
  defp retire_lost_worker(state, issue_id, entry) do
    if lost_worker?(entry) and Map.has_key?(state.running, issue_id) do
      ref = make_ref()
      state = put_in(state.running[issue_id][:ref], ref)
      {:noreply, state} = RetryEngine.handle_agent_down(state, ref, :worker_lost)
      state
    else
      state
    end
  end

  defp release(state, issue_id, entry, fence) do
    ids = Enum.sort(fence.pending_item_ids)
    identifier = entry.identifier
    reason = "Provider delivery fence expired after #{@timeout_seconds}s; pending_item_ids=#{inspect(ids, charlists: :as_lists)}. Lifecycle reconciliation may proceed; delivery is unconfirmed."
    Logger.warning("#{State.issue_context(entry.issue)} #{reason}")

    Signal.alert("ticket.#{identifier}.agent.lifecycle_fence_expired",
      issue: identifier,
      message: reason,
      reason: reason,
      needs_attention: true,
      severity: "warning"
    )

    # No live delivery remains to race with recovery.
    queue_store = Enum.reduce(ids, state.queue_store, &restore_unacknowledged_claim(&1, &2))

    entry = entry |> Map.delete(:lifecycle_fence) |> Map.update(:expired_lifecycle_item_ids, MapSet.new(ids), &MapSet.union(&1, MapSet.new(ids)))
    %{state | queue_store: queue_store, running: Map.put(state.running, issue_id, entry)}
  end

  @doc "Recover fenced claims only after their provider has been terminated."
  @spec recover_terminated_input(State.t(), map()) :: State.t()
  def recover_terminated_input(state, entry) do
    fence = LifecycleFence.fence_for_entry(entry)
    ids = MapSet.union(Map.get(entry, :expired_lifecycle_item_ids, MapSet.new()), if(fence, do: fence.pending_item_ids, else: MapSet.new()))
    queue_store = Enum.reduce(ids, state.queue_store, &restore_unacknowledged_claim(&1, &2))
    %{state | queue_store: queue_store}
  end

  defp restore_unacknowledged_claim(id, store) do
    case AgentQueueStore.get(store, id) do
      %AgentQueueItem{provider_delivered_at: nil, status: :delivered} -> elem(AgentQueueStore.restore_pending(store, id), 0)
      %AgentQueueItem{provider_delivered_at: nil, status: :failed} -> elem(AgentQueueStore.restore_failed_pending(store, id), 0)
      _ -> store
    end
  end
end
