defmodule Aiur.DecisionStore.ReadModel do
  @moduledoc "Retains the last readable Command projection independently of DecisionStore."

  use GenServer

  alias Aiur.{Decision, DecisionStore, DecisionTicketKey}
  alias Aiur.DecisionStore.{Calls, RetainedIndex, Withdrawals}

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(_opts), do: GenServer.start_link(__MODULE__, nil, name: __MODULE__)

  @impl true
  def init(nil) do
    :ets.new(__MODULE__, [:named_table, :public, :ordered_set, read_concurrency: true])
    {:ok, nil}
  end

  @spec initialize(map(), term()) :: map()
  def initialize(state, name) do
    key = if name == DecisionStore, do: DecisionStore, else: self()
    if is_pid(key), do: GenServer.cast(__MODULE__, {:track, key})

    state
    |> Map.merge(%{read_model_key: key, read_model_changes: MapSet.new(), read_model_blockers: %{}})
    |> replace_snapshot()
  end

  @impl true
  def handle_cast({:track, pid}, state) do
    Process.monitor(pid)
    {:noreply, state}
  end

  @impl true
  def handle_info({:DOWN, _ref, :process, pid, _reason}, state) do
    :ets.match_delete(__MODULE__, {{pid, :_, :_}, :_, :_})
    :ets.delete(__MODULE__, {pid, :source})
    :ets.delete(__MODULE__, {pid, :blockers})
    {:noreply, state}
  end

  @spec note_change(map(), String.t()) :: map()
  def note_change(state, id), do: Map.update(state, :read_model_changes, MapSet.new([id]), &MapSet.put(&1, id))

  @spec publish_change(tuple(), map()) :: tuple()
  def publish_change({:stop, _reason, _state} = result, _prior), do: result

  def publish_change(result, prior) do
    position = if elem(result, 0) == :reply, do: 2, else: 1
    next = elem(result, position)
    put_elem(result, position, publish_next(next, prior))
  end

  defp publish_next(next, %{journal_repair: _job}) when not is_map_key(next, :journal_repair),
    do: replace_snapshot(next)

  defp publish_next(next, prior) do
    cond do
      not Withdrawals.readable?(next.health) ->
        if next.health != prior.health, do: invalidate(next.read_model_key)
        next

      not Withdrawals.readable?(prior.health) ->
        replace_snapshot(next)

      MapSet.size(next.read_model_changes) != 0 or next.health != prior.health ->
        case source(next.read_model_key) do
          nil -> replace_snapshot(next)
          {generation, _revision, _health} -> publish_entries(next, next.read_model_changes, generation, false)
        end

      true ->
        next
    end
  end

  defp replace_snapshot(state) do
    key = state.read_model_key

    if Withdrawals.readable?(state.health) do
      old = source(key)
      next = publish_entries(%{state | read_model_blockers: %{}}, Map.keys(state.current), make_ref(), true)
      if old, do: :ets.match_delete(__MODULE__, {{key, elem(old, 0), :_}, :_, :_})
      next
    else
      invalidate(key)
      state
    end
  rescue
    ArgumentError -> state
  end

  defp invalidate(key) do
    :ets.update_element(__MODULE__, {key, :source}, {2, nil})
  rescue
    ArgumentError -> false
  end

  defp publish_entries(state, ids, generation, replace?) do
    key = state.read_model_key

    {rows, blockers} =
      Enum.map_reduce(ids, state.read_model_blockers, fn id, blockers ->
        decision = Map.get(state.current, id)
        row = {{key, generation, id}, decision, Map.get(state.retained_index.audit_keys, id)}

        blockers =
          if decision && Withdrawals.open_blocking_command?(decision) do
            Map.put(blockers, id, {DecisionTicketKey.from_ticket(decision.ticket), decision.ticket.identifier})
          else
            Map.delete(blockers, id)
          end

        {row, blockers}
      end)

    rows = [{{key, :source}, self(), generation, make_ref(), state.health} | rows]

    rows =
      if replace? or blockers != state.read_model_blockers do
        tickets = MapSet.new(blockers, fn {_id, {ticket_key, _identifier}} -> ticket_key end)
        by_ticket = Enum.group_by(blockers, fn {_id, {_ticket_key, identifier}} -> identifier end, &elem(&1, 0))
        [{{key, :blockers}, generation, {:ok, tickets}, by_ticket} | rows]
      else
        rows
      end

    # Publish the revision and its changed rows together so readers can detect a concurrent update.
    :ets.insert(__MODULE__, rows)
    # Remove tombstones only after publishing them with the new revision.
    for {row_key, nil, _audit_key} <- rows, do: :ets.delete(__MODULE__, row_key)
    %{state | read_model_changes: MapSet.new(), read_model_blockers: blockers}
  rescue
    ArgumentError -> state
  end

  @spec blocked_ticket_ids() :: {:ok, MapSet.t(term())} | {:error, :store_unavailable}
  def blocked_ticket_ids, do: live_blockers(3, {:error, :store_unavailable})

  @spec blocking_ids_by_ticket() :: map() | :unavailable
  def blocking_ids_by_ticket, do: live_blockers(4, :unavailable)

  defp live_blockers(position, fallback) do
    with {generation, _revision, _health} <- live_source(),
         ^generation <- :ets.lookup_element(__MODULE__, {DecisionStore, :blockers}, 2, nil) do
      :ets.lookup_element(__MODULE__, {DecisionStore, :blockers}, position, fallback)
    else
      _missing -> fallback
    end
  rescue
    ArgumentError -> fallback
  end

  @spec current_decisions() :: [Decision.t()] | :unavailable
  @spec current_decisions((-> term())) :: [Decision.t()] | :unavailable
  def current_decisions(get_source \\ &live_source/0) do
    case read_rows(DecisionStore, get_source) do
      {:ok, rows, _health} -> Enum.map(rows, &elem(&1, 1))
      :unavailable -> :unavailable
    end
  end

  defp live_source do
    with pid when is_pid(pid) <- Process.whereis(DecisionStore),
         {_, ^pid, generation, revision, health} <- lookup({DecisionStore, :source}) do
      {generation, revision, health}
    end
  end

  defp source(key) do
    case lookup({key, :source}) do
      {_, _pid, generation, revision, health} -> {generation, revision, health}
      nil -> nil
    end
  end

  defp lookup(key) do
    case :ets.lookup(__MODULE__, key) do
      [row] -> row
      [] -> nil
    end
  rescue
    ArgumentError -> nil
  end

  defp read_rows(key, get_source, retries \\ 2) do
    case get_source.() do
      {generation, _revision, health} = snapshot ->
        rows = :ets.select(__MODULE__, [{{{key, generation, :_}, :"$1", :_}, [{:"=/=", :"$1", nil}], [:"$_"]}])

        cond do
          get_source.() == snapshot -> {:ok, rows, health}
          retries > 0 -> read_rows(key, get_source, retries - 1)
          true -> :unavailable
        end

      _missing ->
        :unavailable
    end
  rescue
    ArgumentError -> :unavailable
  end

  @spec retained_page(GenServer.server(), tuple()) :: {:ok, map()} | {:error, :store_unavailable | :invalid_query}
  def retained_page(store, request) do
    key = if store == DecisionStore, do: DecisionStore, else: GenServer.whereis(store)

    case read_rows(key, fn -> retained_source(key) end) do
      {:ok, rows, health} ->
        current = Map.new(rows, fn {{_, _, id}, decision, _audit_key} -> {id, decision} end)
        index = RetainedIndex.from_snapshot(rows)
        elem(Calls.handle_call(request, nil, %{current: current, retained_index: index, health: health}), 1)

      :unavailable ->
        {:error, :store_unavailable}
    end
  rescue
    _error in [ArgumentError, FunctionClauseError] -> {:error, :store_unavailable}
  catch
    :exit, _reason -> {:error, :store_unavailable}
  end

  # Only the default store has a snapshot identity that survives a process restart.
  defp retained_source(DecisionStore), do: source(DecisionStore)

  defp retained_source(pid) when is_pid(pid) do
    if Process.alive?(pid), do: source(pid)
  end

  defp retained_source(_missing), do: nil
end
