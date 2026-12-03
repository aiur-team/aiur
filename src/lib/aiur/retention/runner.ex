defmodule Aiur.Retention.Runner do
  @moduledoc "Schedules optional retention reports and configured cleanup passes."
  use GenServer
  require Logger

  alias Aiur.{Config, DiskWatchdog, Project}

  @poll_ms 300_000
  @pressure_retry_seconds 3_600

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, Project.carry(opts), name: Keyword.get(opts, :name, Project.via(__MODULE__)))

  @impl true
  def init(opts) do
    :ok = Project.adopt(opts)
    schedule(opts)
    {:ok, %{last_pass: nil, last_pressure_pass: nil, task: nil, opts: opts}}
  end

  @impl true
  def handle_info(:check, state) do
    policy = Config.settings!().retention
    now = System.monotonic_time(:second)
    due? = scheduled_due?(policy, state.last_pass, now)
    under_pressure? = pressure?(policy, DiskWatchdog.current())
    state = if under_pressure?, do: state, else: %{state | last_pressure_pass: nil}
    pressure_due? = under_pressure? and retry_due?(state.last_pressure_pass, now)

    next_state =
      if policy.enabled and is_nil(state.task) and (due? or pressure_due?),
        do: start_pass(policy.mode, state, now, under_pressure?),
        else: state

    schedule(state.opts)
    {:noreply, next_state}
  end

  def handle_info({ref, result}, %{task: %Task{ref: ref}} = state) do
    Process.demonitor(ref, [:flush])
    log_result(result)
    {:noreply, %{state | task: nil}}
  end

  def handle_info({:DOWN, ref, :process, _pid, reason}, %{task: %Task{ref: ref}} = state) do
    log_result({:error, reason})
    {:noreply, %{state | task: nil}}
  end

  def handle_info(_message, state), do: {:noreply, state}

  defp start_pass(mode, state, now, under_pressure?) do
    project = Project.Context.current()
    owner = self()
    opts = Keyword.put(state.opts, :apply_allowed?, fn -> apply_allowed?(owner) end)

    task =
      Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn ->
        Process.flag(:priority, :low)

        Project.Context.with_project(project, fn -> run_pass(mode, opts) end)
      end)

    %{state | task: task, last_pass: now, last_pressure_pass: if(under_pressure?, do: now)}
  end

  defp apply_allowed?(owner) do
    Process.alive?(owner) and match?({:ok, %{retention: %{enabled: true, mode: "apply"}}}, Config.settings())
  end

  defp run_pass("apply", opts), do: Aiur.Retention.apply(opts)
  defp run_pass(_mode, opts), do: Aiur.Retention.report(opts)

  defp log_result({:ok, report}), do: Logger.info("retention pass reclaimable_bytes=#{report.reclaimable_bytes}")
  defp log_result({:error, reason}), do: Logger.warning("retention pass failed reason=#{inspect(reason)}")

  @doc false
  @spec pressure?(map(), term()) :: boolean()
  def pressure?(%{low_disk_percent: threshold}, %{worst: %{used_percent: percent}}) when threshold > 0, do: percent >= threshold
  def pressure?(_policy, _status), do: false

  @doc false
  @spec pressure_action(map(), map()) :: String.t()
  def pressure_action(%{enabled: false}, _status), do: "Retention is disabled."
  def pressure_action(%{low_disk_percent: 0}, _status), do: "Retention has no disk-pressure trigger."

  def pressure_action(policy, status) do
    if pressure?(policy, status) do
      case policy.mode do
        "apply" -> "Retention will move eligible data to workspace trash and sweep by the configured age and size limits."
        _ -> "Retention will report eligible data in dry-run mode."
      end
    else
      "Retention's disk-pressure trigger starts at #{policy.low_disk_percent}%."
    end
  end

  defp retry_due?(nil, _now), do: true
  defp retry_due?(last, now), do: now - last >= @pressure_retry_seconds

  defp scheduled_due?(%{interval_hours: 0}, _last, _now), do: false
  defp scheduled_due?(%{interval_hours: hours}, nil, _now), do: hours > 0
  defp scheduled_due?(%{interval_hours: hours}, last, now), do: now - last >= hours * 3_600

  defp schedule(opts), do: Process.send_after(self(), :check, Keyword.get(opts, :poll_ms, @poll_ms))
end
