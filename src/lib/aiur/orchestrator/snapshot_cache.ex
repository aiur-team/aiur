defmodule Aiur.Orchestrator.SnapshotCache do
  @moduledoc "Owns retained fleet snapshots independently of the projection worker."
  use GenServer

  alias Aiur.Project.Table

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, Aiur.Project.carry(opts), name: Aiur.Project.via(__MODULE__))
  end

  @spec get(GenServer.server()) :: map() | nil
  def get(orchestrator) do
    case :ets.lookup(Table.ref(__MODULE__), orchestrator) do
      [{^orchestrator, cached}] -> cached
      [] -> nil
    end
  rescue
    ArgumentError -> nil
  end

  @spec put(GenServer.server(), map()) :: true
  def put(orchestrator, cached), do: :ets.insert(Table.ref(__MODULE__), {orchestrator, cached})

  @spec delete(GenServer.server()) :: :ok
  def delete(orchestrator) do
    :ets.delete(Table.ref(__MODULE__), orchestrator)
    :ets.delete(Table.ref(__MODULE__), {:queue_checks, orchestrator})
    :ok
  end

  @doc false
  @spec put_queue_checks(GenServer.server(), reference() | nil, [map()]) :: :ok
  def put_queue_checks(orchestrator, generation, rows) do
    key = {:queue_checks, orchestrator}

    case Table.ref(__MODULE__) do
      nil -> :ok
      table when rows == [] -> :ets.delete(table, key)
      table -> :ets.insert(table, {key, %{generation: generation, rows: rows}})
    end

    :ok
  end

  @doc false
  @spec queue_checks(GenServer.server(), reference() | nil) :: [map()] | nil
  def queue_checks(orchestrator, generation) do
    case get({:queue_checks, orchestrator}) do
      %{generation: ^generation, rows: rows} -> rows
      _ -> nil
    end
  end

  @impl true
  def init(opts) do
    Aiur.Project.adopt(opts)
    Table.new(__MODULE__, [:public, :set, read_concurrency: true])
    {:ok, nil}
  end
end
