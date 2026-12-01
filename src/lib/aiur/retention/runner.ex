defmodule Aiur.Retention.Runner do
  @moduledoc "Schedules optional retention reports and configured cleanup passes."
  use GenServer
  require Logger

  alias Aiur.Config

  @poll_ms 300_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts, name: Keyword.get(opts, :name, __MODULE__))

  @impl true
  def init(opts) do
    schedule(opts)
    {:ok, %{last_scheduled_run: nil, opts: opts}}
  end

  @impl true
  def handle_info(:check, state) do
    settings = Config.settings!()
    policy = settings.retention
    now = System.system_time(:second)
    due? = scheduled_due?(policy, state.last_scheduled_run, now)
    low_disk? = low_disk?(policy.low_disk_percent)

    next_state =
      if policy.enabled and (due? or low_disk?) do
        run_configured(policy.mode, state.opts)
        %{state | last_scheduled_run: if(due?, do: now, else: state.last_scheduled_run)}
      else
        state
      end

    schedule(state.opts)
    {:noreply, next_state}
  end

  @doc false
  @spec run_configured(String.t(), keyword()) :: :ok | {:error, term()}
  def run_configured(mode, opts) do
    settings = Keyword.get(opts, :settings, Config.settings!())

    if mode in ["report", "apply"] and (mode == "report" or (settings.retention.enabled and settings.retention.mode == "apply")) do
      start_run_task(mode, opts)
    else
      :ok
    end
  end

  defp start_run_task(mode, opts) do
    task = fn ->
      Process.flag(:priority, :low)

      result =
        case mode do
          "apply" -> Aiur.Retention.apply(opts)
          _ -> Aiur.Retention.report(opts)
        end

      case result do
        {:ok, report} -> Logger.info("retention pass mode=#{mode} reclaimable_bytes=#{report.reclaimable_bytes}")
        {:error, reason} -> Logger.warning("retention pass failed reason=#{inspect(reason)}")
      end
    end

    case Task.Supervisor.start_child(Aiur.TaskSupervisor, task) do
      {:ok, _pid} ->
        :ok

      {:error, reason} ->
        Logger.warning("retention task start failed reason=#{inspect(reason)}")
        {:error, reason}
    end
  end

  defp scheduled_due?(%{interval_hours: 0}, _last, _now), do: false
  defp scheduled_due?(%{interval_hours: hours}, nil, _now), do: hours > 0
  defp scheduled_due?(%{interval_hours: hours}, last, now), do: now - last >= hours * 3_600

  defp low_disk?(0), do: false

  defp low_disk?(threshold) do
    case Aiur.DiskWatchdog.current() do
      %{worst: %{used_percent: percent}} -> percent >= threshold
      _ -> false
    end
  end

  defp schedule(opts), do: Process.send_after(self(), :check, Keyword.get(opts, :poll_ms, @poll_ms))
end
