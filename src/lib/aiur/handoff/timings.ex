defmodule Aiur.Handoff.Timings do
  @moduledoc false
  require Logger

  alias Aiur.Handoff.Record
  alias Aiur.JsonStore

  @spec now() :: integer()
  def now, do: System.monotonic_time(:millisecond)

  @spec arm_cold_poll(String.t(), keyword()) :: :ok
  def arm_cold_poll(id, opts) do
    Process.put({__MODULE__, :cold_poll}, {id, Record.path(opts) <> ".consumed", now()})
    :ok
  end

  @spec complete_cold_poll() :: :ok
  def complete_cold_poll do
    with {id, path, started} <- Process.delete({__MODULE__, :cold_poll}),
         {:ok, %{"handoff_id" => ^id} = record} <- JsonStore.read(path) do
      elapsed = now() - started
      JsonStore.write!(path, Map.put(record, "cold_poll_ms", elapsed), mode: 0o600)
      Logger.info("HANDOFF #{id} cold_poll_ms=#{elapsed}")
    end

    :ok
  rescue
    error ->
      Logger.warning("Could not record handoff cold poll timing: #{Exception.message(error)}")
      :ok
  end
end
