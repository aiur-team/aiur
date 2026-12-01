defmodule Aiur.AgentTriggers do
  @moduledoc "Feeds configured schedule and event occurrences into the ordinary conversation start path."

  use GenServer
  require Logger

  alias Aiur.{AgentTriggers.Runs, Config, Events, Instance.LeaderFence, Project}

  @interval_ms 30_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, Project.carry(opts), name: Keyword.get_lazy(opts, :name, fn -> Project.via(__MODULE__) end))
  end

  @impl true
  def init(opts) do
    Project.adopt(opts)

    case Keyword.get_lazy(opts, :triggers, &configured/0) do
      [] -> :ignore
      triggers -> init_triggers(triggers, opts)
    end
  end

  defp configured do
    case Config.settings() do
      {:ok, settings} -> definitions(settings)
      {:error, _reason} -> []
    end
  end

  @doc false
  @spec definitions(map()) :: [map()]
  def definitions(%{agent_triggers: triggers, optimizer: %{enabled: true, cadence: cadence}}),
    do: [%{name: "@optimizer", schedule: cadence, event: nil, native: "optimizer"} | triggers]

  def definitions(%{agent_triggers: triggers}), do: triggers

  defp init_triggers(triggers, opts) do
    with {:ok, root} <- Keyword.get_lazy(opts, :state_dir, &Project.state_dir/0) do
      state = %{
        definitions: Map.new(triggers, &{&1.name, &1}),
        scheduled?: Enum.any?(triggers, & &1.schedule),
        topics: triggers |> Enum.map(& &1.event) |> Enum.reject(&is_nil/1) |> Enum.uniq(),
        exchange: Keyword.get_lazy(opts, :exchange, &Events.exchange_server/0),
        bound: nil,
        root: Path.join(root, "agent-triggers"),
        start: Keyword.fetch!(opts, :start),
        leader?: Keyword.get(opts, :leader?, &LeaderFence.allowed?/0),
        clock: Keyword.get(opts, :clock, fn -> System.system_time(:millisecond) end),
        interval_ms: Keyword.get(opts, :interval_ms, @interval_ms)
      }

      send(self(), :tick)
      {:ok, bind(state)}
    end
  end

  @impl true
  def handle_info(:tick, state) do
    state = bind(state)

    if state.leader?.() do
      report(Runs.retry(state.root, state.definitions, state.start))
      if state.scheduled?, do: select(%{now: state.clock.()}, state)
    end

    Process.send_after(self(), :tick, state.interval_ms)
    {:noreply, state}
  end

  def handle_info({:event, %{topic: topic, id: id}}, state) when is_integer(id) and id > 0 do
    if topic in state.topics and state.leader?.(), do: select(%{topic: topic, id: Integer.to_string(id), now: state.clock.()}, state)
    {:noreply, state}
  end

  def handle_info(_message, state), do: {:noreply, state}

  defp bind(%{topics: []} = state), do: state

  defp bind(state) do
    case GenServer.whereis(state.exchange) do
      pid when is_pid(pid) and pid != state.bound ->
        Enum.each(state.topics, &Events.subscribe(&1, pid))
        %{state | bound: pid}

      _unchanged ->
        state
    end
  catch
    :exit, _reason -> state
  end

  defp select(signal, state) do
    case plan(Map.values(state.definitions), signal) do
      {:ok, plans} ->
        Enum.each(plans, fn %{"name" => name} = plan ->
          report(Runs.submit(state.root, plan, Map.fetch!(state.definitions, name), signal.now, state.start))
        end)

      {:error, _reason} = error ->
        report(error)
    end
  end

  defp plan(triggers, signal) do
    script = Application.app_dir(:aiur, "priv/agent_triggers/plan.mts")
    input = Enum.map(triggers, &Map.take(&1, [:name, :schedule, :event]))
    node = System.find_executable("node")

    if node do
      case System.cmd(node, [script, Jason.encode!(input), Jason.encode!(signal)], stderr_to_stdout: true) do
        {output, 0} -> Jason.decode(output)
        {_output, code} -> {:error, {:trigger_planner_exit, code}}
      end
    else
      {:error, :node_unavailable}
    end
  rescue
    _error in [ArgumentError, ErlangError] -> {:error, :trigger_planner_unavailable}
  end

  defp report(:ok), do: :ok
  defp report({:error, reason}), do: Logger.warning("agent trigger failed: #{inspect(reason)}")
end
