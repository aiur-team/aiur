defmodule Aiur.Orchestrator.Dispatcher.RebaseRework.Marks do
  @moduledoc """
  In-memory rebase-only marks. The orchestrator reads them many times per poll,
  so no read or write here touches a file in the caller (#8061). The ticket
  ledger copy is loaded once at start and kept only for restart durability.
  """

  use GenServer

  require Logger

  alias Aiur.Project.Table
  alias Aiur.TicketLedger.Reasons

  @table __MODULE__

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, Aiur.Project.carry(opts), name: Aiur.Project.via(__MODULE__))
  end

  @spec member?(String.t()) :: boolean()
  def member?(identifier) do
    :ets.member(Table.ref(@table), identifier)
  rescue
    ArgumentError -> false
  end

  @spec put(String.t(), boolean()) :: :ok
  def put(identifier, marked?) do
    table = Table.ref(@table)

    changed? =
      if marked?,
        do: :ets.insert_new(table, {identifier}),
        else: :ets.take(table, identifier) != []

    if changed?, do: GenServer.cast(Aiur.Project.via(__MODULE__), {:persist, identifier}), else: :ok
  rescue
    ArgumentError -> Logger.warning("rebase-only mark not recorded: issue=#{identifier} reason=store_unavailable")
  end

  @impl true
  def init(opts) do
    Aiur.Project.adopt(opts)
    Process.flag(:trap_exit, true)
    table = Table.new(@table, [:public, :set, read_concurrency: true])
    :ets.insert(table, Enum.map(Reasons.rebase_only_identifiers(), &{&1}))
    {:ok, nil}
  end

  # Writes the current value, so casts from racing callers cannot leave an older one.
  @impl true
  def handle_cast({:persist, identifier}, state) do
    case Reasons.record_rebase_only(identifier, member?(identifier)) do
      :ok -> :ok
      {:error, reason} -> Logger.warning("rebase-only mark not persisted: issue=#{identifier} reason=#{inspect(reason)}")
    end

    {:noreply, state}
  end
end
