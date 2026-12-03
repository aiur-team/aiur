defmodule Aiur.Orchestrator.StoreOutage do
  @moduledoc "Bounds unreadable admission evidence independently of the stores that supply it."
  use GenServer

  require Logger

  alias Aiur.Signal

  @timeout_ms :timer.minutes(10)

  @notices %{
    decision: {"system.dispatch.decision_store_timeout", "Decision store unreadable for 10 minutes. Dispatch is proceeding without blocking Command evidence."},
    spend_cap: {"system.dispatch.spend_cap_store_timeout", "Spend-cap evidence unreadable for 10 minutes. Dispatch is proceeding without that cap evidence."},
    outcome: {"system.dispatch.outcome_store_timeout", "Outcome evidence unreadable for 10 minutes. Review handoff is proceeding without Command evidence."}
  }

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(_opts), do: GenServer.start_link(__MODULE__, :ok, name: __MODULE__)

  @impl true
  def init(:ok) do
    :ets.new(__MODULE__, [:named_table, :public, :set, read_concurrency: true, write_concurrency: true])
    {:ok, nil}
  end

  @doc "Returns true once the same observed outage has lasted ten minutes. A successful read ends the episode."
  @spec release?({atom(), term()}, boolean(), keyword()) :: boolean()
  def release?(key, unreadable?, opts \\ []) do
    table = Keyword.get(opts, :table, __MODULE__)

    alert = Keyword.get(opts, :alert, &Signal.alert/2)

    if unreadable? do
      now = Keyword.get_lazy(opts, :now_ms, fn -> System.monotonic_time(:millisecond) end)
      release_unreadable(table, key, now, alert)
    else
      recover(table, key, alert)
    end
  rescue
    ArgumentError -> false
  end

  defp release_unreadable(table, key, now, alert) do
    case :ets.lookup(table, key) do
      [{^key, since, _alerted}] when now - since < @timeout_ms ->
        false

      [{^key, _since, true}] ->
        true

      [{^key, since, false}] ->
        mark_and_alert(table, key, since, alert)

      [] ->
        :ets.insert_new(table, {key, now, false})
        false
    end
  end

  defp mark_and_alert(table, {source, _scope} = key, since, alert) do
    match = [{{:"$1", since, false}, [{:"=:=", :"$1", {:const, key}}], [{{:"$1", since, true}}]}]

    if :ets.select_replace(table, match) == 1 do
      {topic, reason} = Map.fetch!(@notices, source)
      Logger.warning(reason)
      alert.(topic, message: reason, reason: reason, needs_attention: true, severity: "warning")
      true
    else
      match?([{^key, ^since, true}], :ets.lookup(table, key))
    end
  end

  defp recover(table, {source, _scope} = key, alert) do
    if :ets.member(table, key) and match?([{^key, _since, true}], :ets.take(table, key)) do
      {topic, _reason} = Map.fetch!(@notices, source)
      reason = "The store is readable again and Aiur is checking its evidence."
      alert.(topic <> ".resolved", message: reason, reason: reason, needs_attention: false, severity: "info")
    end

    false
  end
end
