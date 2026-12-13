defmodule Aiur.Orchestrator.OperatorMessages.ExternalRework do
  @moduledoc "Restart-safe rework messages waiting for a ticket's remote owner."

  alias Aiur.AgentQueueStore
  alias Aiur.AgentQueueStore.Items
  alias Aiur.Orchestrator.LifecycleFence
  alias Aiur.Orchestrator.OperatorMessages
  alias Aiur.Orchestrator.OperatorMessages.PendingStore

  @spec target(String.t()) :: String.t()
  def target(ticket), do: "external-rework:" <> ticket

  @spec pending(GenServer.server(), [{String.t(), non_neg_integer()}]) :: {:ok, map()} | {:error, term()}
  def pending(server, claims), do: call(server, {:external_rework_pending, claims})

  @spec acknowledge(GenServer.server(), String.t(), pos_integer(), pos_integer(), non_neg_integer()) :: :ok | {:error, term()}
  def acknowledge(server, ticket, id, epoch, generation \\ 0), do: call(server, {:external_rework_ack, ticket, id, epoch, generation})

  @spec prepare(GenServer.server(), String.t(), pos_integer(), pos_integer(), non_neg_integer(), :local | :remote) :: :ok | {:error, term()}
  def prepare(server, ticket, id, epoch, generation \\ 0, kind \\ :local), do: call(server, {:external_rework_prepare, ticket, id, epoch, generation, kind})

  @spec resolve(GenServer.server(), String.t(), pos_integer(), pos_integer(), :replay | :dismiss, non_neg_integer()) :: :ok | {:error, term()}
  def resolve(server, ticket, id, epoch, action, generation \\ 0), do: call(server, {:external_rework_resolve, ticket, id, epoch, action, generation})

  @spec with_lock(String.t(), String.t(), non_neg_integer(), (-> term())) :: term()
  def with_lock(repo, ticket, _id, fun), do: :global.trans({{__MODULE__, repo, ticket}, self()}, fun)

  @spec begin_local(GenServer.server(), String.t(), String.t(), String.t(), pos_integer()) :: {:ok, pos_integer()} | {:error, term()}
  def begin_local(server, ticket, text, message_id, epoch), do: call(server, {:external_rework_begin_local, ticket, text, message_id, epoch})

  @spec enqueue_owner(GenServer.server(), String.t(), map()) :: {:ok, pos_integer()} | {:error, term()}
  def enqueue_owner(server, ticket, payload), do: call(server, {:external_rework_enqueue_owner, ticket, payload}, 30_000)

  @doc false
  @spec handle_enqueue_owner(Aiur.Orchestrator.State.t(), String.t(), map()) :: tuple()
  def handle_enqueue_owner(state, ticket, payload) do
    state |> LifecycleFence.pin_rework(ticket) |> OperatorMessages.send_operator_message_call(ticket, payload)
  end

  @doc false
  @spec handle_begin_local(Aiur.Orchestrator.State.t(), String.t(), String.t(), String.t(), pos_integer()) :: tuple()
  def handle_begin_local(state, ticket, text, message_id, epoch) do
    source = %{kind: :text, body: text, actor: "rework", message_id: message_id, persist_across_restart?: true}

    case OperatorMessages.send_operator_message_call(state, target(ticket), source) do
      {:reply, {:ok, id}, queued} -> begin_local_item(queued, ticket, text, message_id, epoch, id)
      other -> other
    end
  end

  defp begin_local_item(state, ticket, text, message_id, epoch, id) do
    case handle_prepare(state, ticket, id, epoch, 0, :local) do
      {:reply, :ok, prepared} ->
        payload = %{
          kind: :text,
          body: text,
          actor: "rework",
          message_id: "local:" <> message_id,
          delivery_mode: :non_interrupting,
          defer_parked_wake: true,
          persist_across_restart?: true,
          capacity_exempt_external_rework_id: id
        }

        case handle_enqueue_owner(prepared, ticket, payload) do
          {:reply, {:ok, _}, next} -> {:reply, {:ok, id}, next}
          {:reply, {:error, reason}, next} -> {:reply, {:error, {:local_queue_failed, id, reason}}, next}
        end

      {:reply, {:error, reason}, next} ->
        {:reply, {:error, {:prepare_failed, id, reason}}, next}
    end
  end

  @spec handle_pending(Aiur.Orchestrator.State.t(), [{String.t(), non_neg_integer()}]) :: tuple()
  def handle_pending(state, claims) do
    rows = Map.new(claims, fn {ticket, epoch} -> {ticket, messages(state.queue_store, ticket, epoch)} end)
    {:reply, {:ok, rows}, state}
  end

  @spec handle_ack(Aiur.Orchestrator.State.t(), String.t(), pos_integer(), pos_integer(), non_neg_integer()) :: tuple()
  def handle_ack(state, ticket, id, epoch, generation) do
    expected = target(ticket)

    case AgentQueueStore.get(state.queue_store, id) do
      %{target_issue_identifier: ^expected, actor: "rework", status: :pending} = item ->
        if generation(item.delivery) == generation and item.delivery[:external_rework_prepared_epoch] in [nil, epoch] do
          delivery = item.delivery |> Map.put(:external_rework_ack_epoch, epoch) |> clear_prepared()
          save(state, Items.put_item(state.queue_store, %{item | delivery: delivery}))
        else
          {:reply, {:error, :stale_generation}, state}
        end

      _ ->
        {:reply, {:error, :unknown_rework_message}, state}
    end
  end

  @spec handle_prepare(Aiur.Orchestrator.State.t(), String.t(), pos_integer(), pos_integer(), non_neg_integer(), :local | :remote) :: tuple()
  def handle_prepare(state, ticket, id, epoch, generation, kind) do
    expected = target(ticket)

    case AgentQueueStore.get(state.queue_store, id) do
      %{target_issue_identifier: ^expected, actor: "rework", status: :pending} = item ->
        prepare_item(state, item, epoch, generation, kind)

      _ ->
        {:reply, {:error, :unknown_rework_message}, state}
    end
  end

  defp prepare_item(state, item, epoch, generation, kind) do
    delivery = item.delivery

    cond do
      generation(delivery) != generation ->
        {:reply, {:error, :stale_generation}, state}

      is_integer(delivery[:external_rework_ack_epoch]) ->
        {:reply, {:error, :delivery_uncertain}, state}

      is_nil(delivery[:external_rework_prepared_epoch]) and kind in [:local, :remote] ->
        updated = delivery |> Map.put(:external_rework_prepared_epoch, epoch) |> Map.put(:external_rework_prepared_kind, kind)
        save(state, Items.put_item(state.queue_store, %{item | delivery: updated}))

      true ->
        {:reply, {:error, :delivery_uncertain}, state}
    end
  end

  @spec handle_resolve(Aiur.Orchestrator.State.t(), String.t(), pos_integer(), pos_integer(), :replay | :dismiss, non_neg_integer()) :: tuple()
  def handle_resolve(state, ticket, id, _epoch, action, generation) do
    expected = target(ticket)

    case AgentQueueStore.get(state.queue_store, id) do
      %{target_issue_identifier: ^expected, actor: "rework", status: :pending, delivery: delivery} = item ->
        if generation(delivery) == generation and (is_integer(delivery[:external_rework_ack_epoch]) or is_integer(delivery[:external_rework_prepared_epoch])),
          do: resolve_item(state, item, action),
          else: {:reply, {:error, :not_uncertain}, state}

      _ ->
        {:reply, {:error, :unknown_rework_message}, state}
    end
  end

  defp resolve_item(state, item, :replay) do
    if is_integer(item.delivery[:external_rework_prepared_epoch]) and item.delivery[:external_rework_prepared_kind] != :local do
      {:reply, {:error, :remote_attempt_unsettled}, state}
    else
      delivery = item.delivery |> Map.drop([:external_rework_ack_epoch, :external_rework_ack_at]) |> clear_prepared() |> Map.update(:external_rework_replay_generation, 1, &(&1 + 1))
      save(state, Items.put_item(state.queue_store, %{item | delivery: delivery}))
    end
  end

  defp resolve_item(state, item, :dismiss) do
    {store, _} = AgentQueueStore.mark_consumed(state.queue_store, item.id)
    save(state, Items.remove_pending_id(store, item.target_issue_identifier, item.id))
  end

  defp resolve_item(state, _item, _action), do: {:reply, {:error, :invalid_resolution}, state}

  defp clear_prepared(delivery), do: Map.drop(delivery, [:external_rework_prepared_epoch, :external_rework_prepared_kind])
  defp generation(delivery), do: delivery[:external_rework_replay_generation] || 0

  @spec uncertain?(map(), non_neg_integer(), boolean()) :: boolean()
  def uncertain?(item, epoch, unavailable?) do
    is_integer(item.prepared_epoch) or (is_integer(item.ack_epoch) and (unavailable? or item.ack_epoch != epoch))
  end

  defp save(state, store) do
    case PendingStore.save(store) do
      :ok -> {:reply, :ok, %{state | queue_store: store}}
      {:error, reason} -> {:reply, {:error, {:persistence_failed, reason}}, state}
    end
  end

  defp messages(store, ticket, epoch) do
    for %{actor: "rework", status: :pending, body: %{text: text}} = item <- AgentQueueStore.list_pending(store, target(ticket)),
        row = Map.put(view(item), :text, text),
        epoch == 0 or (is_nil(row.ack_epoch) and is_nil(row.prepared_epoch)),
        do: row
  end

  defp view(item),
    do: %{
      id: item.id,
      message_id: item.message_id,
      ack_epoch: item.delivery[:external_rework_ack_epoch],
      prepared_epoch: item.delivery[:external_rework_prepared_epoch],
      generation: generation(item.delivery)
    }

  defp call(server, request, timeout \\ 5_000) do
    GenServer.call(server, request, timeout)
  catch
    :exit, _ -> {:error, :orchestrator_unavailable}
  end
end
