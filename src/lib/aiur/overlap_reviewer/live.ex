defmodule Aiur.OverlapReviewer.Live do
  @moduledoc "Refreshes advisory branch and PR evidence off the worker dispatch path."

  use GenServer
  @behaviour Aiur.PeriodicWorker

  require Logger

  alias Aiur.AgentRunner.OverlapPrompt
  alias Aiur.{Config, PeriodicWorker, Project}
  alias Aiur.OverlapReviewer.{Coordination, LiveCapture, LiveIndex}
  alias Aiur.Project.Table

  @interval_ms 60_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, Project.carry(opts), name: Project.via(__MODULE__))
  end

  @impl GenServer
  def init(opts) do
    Project.adopt(opts)
    enabled? = Application.get_env(:aiur, :executor_sweep_interval_ms, @interval_ms) > 0 or Config.settings!().agent.overlap_hot_paths != []
    table = if enabled?, do: Table.new(OverlapPrompt, [:protected, :set, read_concurrency: true])

    if enabled? do
      if Config.settings!().agent.overlap_hot_paths == [], do: PeriodicWorker.schedule_tick(@interval_ms), else: send(self(), :tick)
    end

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
    {local, manifest, running, cache, issues} = state.read.(state.cache, now)
    hot_paths = Config.settings!().agent.overlap_hot_paths
    admission = if hot_paths == [], do: nil, else: %{hot_paths: hot_paths, repo: String.downcase(Aiur.GitHub.Config.repo() || ""), issues: Enum.flat_map(issues, &LiveIndex.admission_issue/1)}

    case LiveIndex.match(local, LiveIndex.other_rows(), manifest, now, admission) do
      {:ok, %{"rows" => rows, "matches" => matches, "admission" => decisions}} ->
        :ets.insert(state.table, {:snapshot, %{rows: rows, matches: matches, admission: decisions, hot_paths: hot_paths, observed_at: now}})
        {notices, commands} = Coordination.deliver(matches, running, state.notices, state.commands, state.delivery)
        %{state | cache: cache, notices: notices, commands: commands}

      :unavailable ->
        %{state | cache: cache}
    end
  end
end
