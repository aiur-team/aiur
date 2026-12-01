defmodule Aiur.BuildQueue.Boot do
  @moduledoc false
  require Logger

  alias Aiur.BuildQueue.{AttentionHealth, Hints, Recovery}

  @spec initialize(map(), term(), (map() -> term()), (map() -> map()), (map() -> map())) :: map()
  def initialize(state, {:error, :unsupported}, _schedule_tick, _subscribe, _request), do: %{state | status: :unsupported_tracker}

  def initialize(state, _probe, schedule_tick, subscribe, request) do
    Hints.create_table()
    recover(state, schedule_tick, subscribe, request)
  end

  defp recover(state, schedule_tick, subscribe, request) do
    # Safe ETF decoding needs the producer atoms present before store recovery.
    Enum.each([Aiur.BuildQueue.Planner, Aiur.BuildQueue.PlannerPolicy, Aiur.BuildQueue.Readiness, Aiur.BuildQueue.Attention, Recovery], &Code.ensure_loaded!/1)

    case state.store.load() do
      {:ok, document} ->
        Phoenix.PubSub.subscribe(Aiur.PubSub, state.open_issues_topic)
        state = %{state | status: :running, document: document}
        schedule_tick.(state)
        state |> subscribe.() |> request.()

      {:error, reason} ->
        Logger.error("Build queue store unavailable: #{inspect(reason)}")
        AttentionHealth.store(%{state | status: :store_unavailable})
    end
  end
end
