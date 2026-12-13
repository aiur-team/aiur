defmodule Aiur.Orchestrator.OperatorMessages.ExternalRework do
  @moduledoc "Restart-safe rework messages waiting for a ticket's remote owner."

  alias Aiur.AgentQueueStore
  alias Aiur.AgentQueueStore.Items
  alias Aiur.Orchestrator.OperatorMessages.PendingStore

  @spec target(String.t()) :: String.t()
  def target(ticket), do: "external-rework:" <> ticket

  @spec pending(GenServer.server(), [{String.t(), pos_integer()}]) :: {:ok, map()} | {:error, term()}
  def pending(server, claims), do: call(server, {:external_rework_pending, claims})

  @spec acknowledge(GenServer.server(), String.t(), pos_integer(), pos_integer()) :: :ok | {:error, term()}
  def acknowledge(server, ticket, id, epoch), do: call(server, {:external_rework_ack, ticket, id, epoch})

  @spec prune_closed(GenServer.server(), MapSet.t(String.t()), integer()) :: :ok | {:error, term()}
  def prune_closed(server, open, listed_from_ms), do: call(server, {:external_rework_prune_closed, open, listed_from_ms})

  @spec handle_pending(Aiur.Orchestrator.State.t(), [{String.t(), pos_integer()}]) :: tuple()
  def handle_pending(state, claims) do
    rows = Map.new(claims, fn {ticket, epoch} -> {ticket, messages(state.queue_store, ticket, epoch)} end)
    {:reply, {:ok, rows}, state}
  end

  @spec handle_ack(Aiur.Orchestrator.State.t(), String.t(), pos_integer(), pos_integer()) :: tuple()
  def handle_ack(state, ticket, id, epoch) do
    expected = target(ticket)

    case AgentQueueStore.get(state.queue_store, id) do
      %{target_issue_identifier: ^expected, actor: "rework", status: :pending} = item ->
        item = %{item | delivery: Map.put(item.delivery, :external_rework_ack_epoch, epoch)}
        store = Items.put_item(state.queue_store, item)

        case PendingStore.save(store) do
          :ok -> {:reply, :ok, %{state | queue_store: store}}
          {:error, reason} -> {:reply, {:error, {:persistence_failed, reason}}, state}
        end

      _ ->
        {:reply, {:error, :unknown_rework_message}, state}
    end
  end

  @spec handle_prune_closed(Aiur.Orchestrator.State.t(), MapSet.t(String.t()), integer()) :: tuple()
  def handle_prune_closed(state, open, listed_from_ms) do
    items =
      state.queue_store.items
      |> Map.values()
      |> Enum.filter(fn
        %{target_issue_identifier: "external-rework:" <> ticket, actor: "rework", status: :pending, delivery: delivery, inserted_at: %DateTime{} = at} ->
          is_integer(delivery[:external_rework_ack_epoch]) and not MapSet.member?(open, ticket) and DateTime.to_unix(at, :millisecond) <= listed_from_ms

        _ ->
          false
      end)

    store =
      Enum.reduce(items, state.queue_store, fn item, acc ->
        {acc, _} = AgentQueueStore.mark_consumed(acc, item.id)
        Items.remove_pending_id(acc, item.target_issue_identifier, item.id)
      end)

    case if(items == [], do: :ok, else: PendingStore.save(store)) do
      :ok -> {:reply, :ok, %{state | queue_store: store}}
      {:error, reason} -> {:reply, {:error, {:persistence_failed, reason}}, state}
    end
  end

  defp messages(store, ticket, epoch) do
    for %{id: id, actor: "rework", status: :pending, body: %{text: text}} = item <- AgentQueueStore.list_pending(store, target(ticket)),
        item.delivery[:external_rework_ack_epoch] != epoch,
        do: %{id: id, text: text, message_id: item.message_id, ack_epoch: item.delivery[:external_rework_ack_epoch]}
  end

  defp call(server, request) do
    GenServer.call(server, request, 5_000)
  catch
    :exit, _ -> {:error, :orchestrator_unavailable}
  end
end
