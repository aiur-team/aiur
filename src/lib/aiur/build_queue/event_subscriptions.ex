defmodule Aiur.BuildQueue.EventSubscriptions do
  @moduledoc false

  require Logger
  alias Aiur.BuildQueue.FeatureWatch

  @spec subscribe(map(), [String.t()]) :: map()
  def subscribe(%{exchange_pid: pid} = state, _patterns) when is_pid(pid), do: FeatureWatch.subscribe(state)

  def subscribe(state, patterns) do
    case GenServer.whereis(state.exchange) do
      nil -> FeatureWatch.subscribe(state)
      pid -> bind(FeatureWatch.subscribe(state), pid, patterns)
    end
  end

  defp bind(state, pid, patterns) do
    Enum.each(patterns, &Aiur.Events.subscribe(&1, state.exchange))
    Process.monitor(pid)
    %{state | exchange_pid: pid}
  catch
    :exit, reason ->
      Logger.warning("Build queue Exchange subscription unavailable: #{inspect(reason)}")
      state
  end
end
