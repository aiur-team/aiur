defmodule Aiur.DecisionStore.ReadModel do
  @moduledoc "Retains the last readable Command projection independently of DecisionStore."

  use GenServer

  alias Aiur.{Decision, DecisionStore, DecisionTicketKey}
  alias Aiur.DecisionStore.{Calls, Withdrawals}

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(_opts), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)

  @impl true
  def init(nil) do
    :ets.new(__MODULE__, [:named_table, :public, read_concurrency: true])
    {:ok, nil}
  end

  @spec initialize(map(), term()) :: map()
  def initialize(state, name) do
    key = if name == DecisionStore, do: DecisionStore, else: self()
    if is_pid(key), do: GenServer.cast(__MODULE__, {:track, key})
    state = Map.put(state, :read_model_key, key)
    publish(state)
    state
  end

  @impl true
  def handle_cast({:track, pid}, state) do
    Process.monitor(pid)
    {:noreply, state}
  end

  @impl true
  def handle_info({:DOWN, _ref, :process, pid, _reason}, state) do
    :ets.delete(__MODULE__, pid)
    {:noreply, state}
  end

  @spec publish_change(tuple(), map()) :: tuple()
  def publish_change({:stop, _reason, _state} = result, _prior), do: result

  def publish_change(result, prior) do
    next = elem(result, if(elem(result, 0) == :reply, do: 2, else: 1))

    if next.last_event_id != prior.last_event_id or next.health != prior.health or
         (Map.has_key?(prior, :journal_repair) and not Map.has_key?(next, :journal_repair)) do
      publish(next)
    end

    result
  end

  # The last readable row survives the singleton's restart. Only serve its
  # blocker IDs for the same live producer and while its reads are valid.
  defp publish(state) do
    key = state.read_model_key

    if Withdrawals.readable?(state.health) do
      blockers = Enum.filter(Map.values(state.current), &Withdrawals.open_blocking_command?/1)
      tickets = MapSet.new(blockers, &DecisionTicketKey.from_ticket(&1.ticket))
      by_ticket = Enum.group_by(blockers, & &1.ticket.identifier, & &1.decision_id)
      :ets.insert(__MODULE__, {key, self(), {:ok, tickets}, state.current, Map.take(state, [:retained_index, :health]), by_ticket})
    else
      :ets.insert_new(__MODULE__, {key, self(), {:error, :store_unavailable}, nil, nil, nil})
      :ets.update_element(__MODULE__, key, [{2, nil}, {3, {:error, :store_unavailable}}])
    end
  rescue
    ArgumentError -> :ok
  end

  @spec blocked_ticket_ids() :: {:ok, MapSet.t(term())} | {:error, :store_unavailable}
  def blocked_ticket_ids, do: live_projection(3, {:error, :store_unavailable})

  @spec current_decisions() :: [Decision.t()]
  def current_decisions, do: live_projection(4, %{}) |> Map.values()

  @spec blocking_ids_by_ticket() :: map() | :unavailable
  def blocking_ids_by_ticket, do: live_projection(6, :unavailable)

  defp live_projection(position, fallback) do
    with pid when is_pid(pid) <- Process.whereis(DecisionStore),
         ^pid <- :ets.lookup_element(__MODULE__, DecisionStore, 2, nil) do
      :ets.lookup_element(__MODULE__, DecisionStore, position, fallback)
    else
      _missing -> fallback
    end
  rescue
    ArgumentError -> fallback
  end

  @spec retained_page(GenServer.server(), tuple()) :: {:ok, map()} | {:error, :store_unavailable | :invalid_query}
  def retained_page(store, request) do
    key = if store == DecisionStore, do: DecisionStore, else: GenServer.whereis(store)

    case :ets.lookup(__MODULE__, key) do
      [{^key, _producer, _blockers, current, metadata, _by_ticket}] when is_map(metadata) ->
        elem(Calls.handle_call(request, nil, Map.put(metadata, :current, current)), 1)

      _missing ->
        {:error, :store_unavailable}
    end
  rescue
    _error in [ArgumentError, FunctionClauseError] -> {:error, :store_unavailable}
  catch
    :exit, _reason -> {:error, :store_unavailable}
  end
end
