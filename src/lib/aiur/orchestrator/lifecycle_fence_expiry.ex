defmodule Aiur.Orchestrator.LifecycleFenceExpiry do
  @moduledoc "Bounds provider-delivery fences without discarding their queued input."

  require Logger

  alias Aiur.{AgentQueueItem, AgentQueueStore, Issue, Signal}
  alias Aiur.Orchestrator.{LifecycleFence, RetryEngine, State}
  alias Aiur.Orchestrator.OperatorMessages.HeldReads

  @timeout_seconds 120

  @spec reconcile(State.t(), DateTime.t()) :: State.t()
  def reconcile(%State{} = state, now \\ DateTime.utc_now()) do
    Enum.reduce(state.running, state, fn {issue_id, entry}, current ->
      reconcile_entry(current, issue_id, entry, now)
    end)
  end

  @doc "Check the worker handoff and release undeliverable input in the same serialized call."
  @spec check_handoff(State.t(), Issue.t()) :: {:reply, [String.t()], State.t()}
  def check_handoff(state, issue) do
    case LifecycleFence.handoff_fence(state, issue) do
      {issue_id, fence} ->
        {next, pending} = reconcile_pending(state, issue_id, state.running[issue_id], fence, DateTime.utc_now())
        {:reply, pending, next}

      nil ->
        {:reply, [], state}
    end
  end

  defp reconcile_entry(state, issue_id, entry, now) do
    fence = LifecycleFence.fence_for_entry(entry)

    cond do
      not match?(%{opened_at: %DateTime{}}, fence) -> state
      inactive_provider?(entry) -> expire_inactive(state, issue_id, entry, fence, now)
      is_pid(entry[:pid]) or is_binary(entry[:turn_id]) -> elem(reconcile_pending(state, issue_id, entry, fence, now), 0)
      true -> state
    end
  end

  defp expire_inactive(state, issue_id, entry, fence, now) do
    if expired?(now, fence.opened_at), do: state |> release(issue_id, entry, fence) |> retire_lost_worker(issue_id, entry), else: state
  end

  defp reconcile_pending(state, issue_id, entry, fence, now) do
    pending_ids = state.queue_store |> AgentQueueStore.list_pending(entry.identifier) |> MapSet.new(& &1.id)

    {next, pending, released} =
      fence.pending_item_ids
      |> Enum.sort(:desc)
      |> Enum.reduce({state, [], []}, fn id, {current, pending, released} ->
        item = AgentQueueStore.get(current.queue_store, id)
        %{opened_at: opened_at, kind: kind} = get_in(fence, [:pending_item_details, id]) || legacy_item_details(item, fence[:opened_at])
        status = delivery_status(item, entry, MapSet.member?(pending_ids, id), expired?(now, opened_at))
        description = "#{id} (#{kind}, #{status})"

        case status do
          :acknowledged -> {LifecycleFence.clear_pending_item(current, issue_id, id), pending, released}
          channel when channel in [:pull, :provider] -> {current, [description | pending], released}
          _ -> {expire_item(current, issue_id, id, status), pending, [description | released]}
        end
      end)

    alert_released(entry, released)
    {next, pending}
  end

  defp legacy_item_details(%AgentQueueItem{} = item, opened_at), do: %{kind: item.category, opened_at: item.inserted_at || opened_at}
  defp legacy_item_details(nil, opened_at), do: %{kind: :unknown, opened_at: opened_at}

  defp delivery_status(%{target_issue_identifier: identifier} = item, %{identifier: identifier} = entry, indexed?, expired?) do
    cond do
      item.provider_delivered_at || item.read_at -> :acknowledged
      item.status == :pending -> pending_status(item, entry, indexed?, expired?)
      item.status in [:consumed, :superseded, :failed] -> item.status
      true -> provider_status(expired?)
    end
  end

  defp delivery_status(_item, _entry, _indexed?, _expired?), do: :missing

  defp pending_status(_item, _entry, false, _expired?), do: :missing_pending_index
  defp pending_status(%{delivery: %{consume_at: :pull}} = item, entry, true, expired?), do: pull_status(item, entry, expired?)
  defp pending_status(_item, _entry, true, expired?), do: provider_status(expired?)

  defp provider_status(true), do: :unreadable_timeout
  defp provider_status(false), do: :provider

  defp pull_status(item, entry, expired?) do
    cond do
      not HeldReads.held?(item) -> :unreadable_pull
      get_in(entry, [:session_execution, :pull_tool_installed]) == false -> :pull_tool_unavailable
      entry[:held_read_status] == :cursor_unavailable and expired? -> :read_cursor_unavailable
      true -> :pull
    end
  end

  defp expired?(now, %DateTime{} = since), do: DateTime.diff(now, since, :second) >= @timeout_seconds
  defp expired?(_now, _since), do: true

  defp expire_item(state, issue_id, id, status) do
    next = LifecycleFence.clear_pending_item(state, issue_id, id)

    # Retry claimed or failed input only after the live provider has stopped.
    if status in [:failed, :unreadable_timeout],
      do: update_in(next.running[issue_id], &remember_expired(&1, [id])),
      else: next
  end

  defp alert_released(_entry, []), do: :ok

  defp alert_released(entry, released) do
    alert(entry, "Provider delivery fence released for #{Enum.join(released, ", ")}. Delivery is unconfirmed.")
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
    reason = "Provider delivery fence expired after #{@timeout_seconds}s; pending_item_ids=#{inspect(ids, charlists: :as_lists)}. Lifecycle reconciliation may proceed; delivery is unconfirmed."
    alert(entry, reason)

    # No live delivery remains to race with recovery.
    queue_store = Enum.reduce(ids, state.queue_store, &restore_unacknowledged_claim(&1, &2))

    entry = entry |> Map.delete(:lifecycle_fence) |> remember_expired(ids)
    %{state | queue_store: queue_store, running: Map.put(state.running, issue_id, entry)}
  end

  defp alert(entry, reason) do
    identifier = entry.identifier
    Logger.warning("#{State.issue_context(entry.issue)} #{reason}")

    Signal.alert("ticket.#{identifier}.agent.lifecycle_fence_expired",
      issue: identifier,
      message: reason,
      reason: reason,
      needs_attention: true,
      severity: "warning"
    )
  end

  defp remember_expired(entry, ids) do
    expired = MapSet.new(ids)
    Map.update(entry, :expired_lifecycle_item_ids, expired, &MapSet.union(&1, expired))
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
