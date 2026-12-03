defmodule Aiur.OverlapReviewer.Live do
  @moduledoc "Refreshes advisory branch and PR evidence off the worker dispatch path."

  use GenServer
  @behaviour Aiur.PeriodicWorker

  require Logger

  alias Aiur.AgentRunner.OverlapPrompt
  alias Aiur.OverlapReviewer.{Coordination, LiveCapture, LiveIndex}
  alias Aiur.{PeriodicWorker, Project}
  alias Aiur.Project.Table

  @interval_ms 60_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, Project.carry(opts), name: Project.via(__MODULE__))
  end

  @impl GenServer
  def init(opts) do
    Project.adopt(opts)
    enabled? = Application.get_env(:aiur, :executor_sweep_interval_ms, @interval_ms) > 0
    table = if enabled?, do: Table.new(OverlapPrompt, [:protected, :set, read_concurrency: true])
    if enabled?, do: PeriodicWorker.schedule_tick(@interval_ms)

    {:ok,
     %{
       table: table,
       read: Keyword.get(opts, :read, &LiveCapture.read/2),
       delivery: Keyword.get(opts, :delivery, []),
       cache: %{},
       notices: MapSet.new(),
       commands: MapSet.new()
     }}
  end

  @impl GenServer
  def handle_info(:tick, %{table: table} = state) when not is_nil(table) do
    state = PeriodicWorker.run_tick(__MODULE__, state)
    PeriodicWorker.schedule_tick(@interval_ms)
    {:noreply, state}
  end

  def handle_info(_message, state) do
    Logger.debug("Overlap reviewer ignored an unexpected message")
    {:noreply, state}
  end

  @impl PeriodicWorker
  def tick(state) do
    now = System.system_time(:millisecond)
    {local, manifest, running, cache} = state.read.(state.cache, now)

    case LiveIndex.match(local, LiveIndex.other_rows(), manifest, now) do
      {:ok, %{"rows" => rows, "matches" => matches}} ->
        :ets.insert(state.table, {:snapshot, %{rows: rows, matches: matches, observed_at: now}})
        {notices, commands} = Coordination.deliver(matches, running, state.notices, state.commands, state.delivery)
        %{state | cache: cache, notices: notices, commands: commands}

      :unavailable ->
        %{state | cache: cache}
    end
  end
end
