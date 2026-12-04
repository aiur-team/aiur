defmodule Aiur.Handoff.Timings do
  @moduledoc false
  require Logger

  alias Aiur.Handoff.Record

  @spec now() :: integer()
  def now, do: System.monotonic_time(:millisecond)

  # Names the step inside one worker's adoption that is slow; steps under a second stay quiet.
  @spec step(String.t(), atom(), (-> result), non_neg_integer()) :: result when result: term()
  def step(identifier, name, fun, threshold_ms \\ 1_000) do
    started = now()
    result = fun.()
    elapsed = now() - started
    if elapsed >= threshold_ms, do: Logger.info("HANDOFF_STEP ticket=#{identifier} step=#{name} ms=#{elapsed}")
    result
  end

  @spec arm_cold_poll(String.t(), keyword()) :: :ok
  def arm_cold_poll(id, opts) do
    Process.put({__MODULE__, :cold_poll}, {id, Record.path(opts), now()})
    :ok
  end

  @spec complete_cold_poll() :: :ok
  def complete_cold_poll do
    case Process.delete({__MODULE__, :cold_poll}) do
      nil ->
        :ok

      {id, path, started} ->
        elapsed = now() - started
        Logger.info("HANDOFF #{id} cold_poll_ms=#{elapsed}")
        persist_async(path, id, elapsed)
    end
  end

  defp persist_async(path, id, elapsed) do
    case Task.Supervisor.start_child(Aiur.TaskSupervisor, fn -> Record.record_cold_poll(path, id, elapsed) end) do
      {:ok, _pid} -> :ok
      {:error, reason} -> Logger.warning("Could not schedule handoff cold poll timing: #{inspect(reason)}")
    end
  end
end
