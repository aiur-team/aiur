defmodule Aiur.Signal.StoreOutage do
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

  @doc "Milliseconds until a pending dispatch-store timeout should be rechecked."
  @spec dispatch_retry_in_ms([tuple()], integer()) :: non_neg_integer() | nil
  def dispatch_retry_in_ms(keys, now_ms) do
    for key <- Enum.uniq(keys),
        {^key, since, false} <- :ets.lookup(__MODULE__, key),
        reduce: nil do
      earliest ->
        remaining = max(0, since + @timeout_ms - now_ms)
        if is_integer(earliest), do: min(earliest, remaining), else: remaining
    end
  rescue
    ArgumentError -> nil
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

      [{^key, _since, state}] when state in [:publishing, true] ->
        true

      [{^key, since, false}] ->
        mark_and_alert(table, key, since, alert)

      [] ->
        :ets.insert_new(table, {key, now, false})
        false
    end
  end

  defp mark_and_alert(table, key, since, alert) do
    if change_alert_state(table, key, since, false, :publishing) do
      publish_outage(table, key, since, alert)
      true
    else
      match?([{^key, ^since, state}] when state in [:publishing, true], :ets.lookup(table, key))
    end
  end

  defp publish_outage(table, key, since, alert) do
    {topic, reason} = notice(key)
    Logger.warning(reason)

    case alert.(topic, message: reason, reason: reason, needs_attention: true, severity: "warning") do
      :ok ->
        # Recovery can clear the episode while the alert is in flight.
        if not change_alert_state(table, key, since, :publishing, true), do: resolve_alert(key, alert)

      _error ->
        change_alert_state(table, key, since, :publishing, false)
    end
  end

  defp change_alert_state(table, key, since, old, new) do
    match = [{{:"$1", since, old}, [{:"=:=", :"$1", {:const, key}}], [{{:"$1", since, new}}]}]
    :ets.select_replace(table, match) == 1
  end

  defp recover(table, key, alert) do
    if :ets.member(table, key) and match?([{^key, _since, true}], :ets.take(table, key)) do
      resolve_alert(key, alert)
    end

    false
  end

  defp resolve_alert(key, alert) do
    {topic, _reason} = notice(key)
    reason = "The store is readable again and Aiur is checking its evidence."
    alert.(topic <> ".resolved", message: reason, reason: reason, needs_attention: false, severity: "info")
  end

  defp notice({:decision, {nil, _store}}), do: Map.fetch!(@notices, :decision)
  defp notice({:spend_cap, {nil, :store}}), do: Map.fetch!(@notices, :spend_cap)
  defp notice({:outcome, nil}), do: Map.fetch!(@notices, :outcome)

  defp notice({source, scope}) do
    {topic, reason} = Map.fetch!(@notices, source)
    suffix = :crypto.hash(:sha256, :erlang.term_to_binary(scope)) |> Base.encode16(case: :lower)
    {topic <> "." <> suffix, reason}
  end
end
