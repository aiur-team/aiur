defmodule Aiur.Orchestrator.OperatorMessages.CorrelatedEnqueue do
  @moduledoc false

  alias Aiur.Orchestrator.OperatorMessages.{PendingStore, Unread}

  @spec finish(map(), map() | nil, term(), map(), atom(), keyword()) :: term()
  def finish(state, running_entry, queue_store, item, status, callbacks) do
    case persist(queue_store, item) do
      :ok -> accept(state, running_entry, queue_store, item, status, callbacks)
      {:error, reason} -> {{:error, {:persistence_failed, reason}}, state}
    end
  end

  defp persist(queue_store, %{persist_across_restart?: true}), do: PendingStore.save(queue_store)
  defp persist(_queue_store, _item), do: :ok

  defp accept(state, running_entry, queue_store, item, status, callbacks) do
    queue_store = notify_accepted(state, running_entry, queue_store, item, status, callbacks)

    next_state =
      %{state | queue_store: queue_store}
      |> callbacks[:replace_completed_runner].(running_entry, item.delivery)
      |> callbacks[:protect_item].(item, status)

    {{:ok, %{status: status, item: item}}, next_state}
  end

  defp notify_accepted(state, running_entry, queue_store, item, status, callbacks)
       when status in [:accepted, :retried] do
    Unread.broadcast_change(state.queue_store, queue_store, item.target_issue_identifier)
    callbacks[:record_evidence].(item)
    callbacks[:notify_enqueued].(%{state | queue_store: queue_store}, running_entry, item)
  end

  defp notify_accepted(_state, _running_entry, queue_store, _item, _status, _callbacks), do: queue_store
end
