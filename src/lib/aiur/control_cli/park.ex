defmodule Aiur.ControlCLI.Park do
  @moduledoc false

  alias Aiur.ControlCLI.Reasons
  import Aiur.ControlCLI.Protocol, only: [control_error: 1, exit_marker: 1, guarded: 2]

  @spec clear([String.t()]) :: :ok
  def clear(targets) do
    guarded("park --clear", fn ->
      case GenServer.call(Aiur.Project.whereis(Aiur.Orchestrator), {:clear_park, targets}, 5_000) do
        {:ok, :pending} ->
          IO.puts("park clear accepted for #{Enum.map_join(targets, ", ", &"##{&1}")}; tracker update pending")
          exit_marker(0)

        {:error, reason} ->
          control_error("Could not clear park markers: #{Reasons.format_reason(reason)}")
          exit_marker(1)
      end
    end)
  end

  @spec run([String.t()]) :: :ok
  def run(targets) do
    guarded("park", fn ->
      results = Enum.map(targets, fn id -> {id, GenServer.call(Aiur.Project.whereis(Aiur.Orchestrator), {:park_agent, to_string(id)}, 5_000)} end)

      Enum.each(results, fn
        {id, {:ok, :pending}} -> IO.puts("parking ##{id}; tracker marker write pending")
        {id, {:ok, :already_parked}} -> IO.puts("##{id} already parked")
        {id, {:error, reason}} -> control_error("✗ ##{id} could not be parked: #{Reasons.format_reason(reason)}")
      end)

      exit_marker(if Enum.any?(results, &match?({_, {:error, _}}, &1)), do: 1, else: 0)
    end)
  end
end
