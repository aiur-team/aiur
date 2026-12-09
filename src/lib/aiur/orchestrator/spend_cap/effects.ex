defmodule Aiur.Orchestrator.SpendCap.Effects do
  @moduledoc "Runs the spend-cap store's exhaustion effects and tracks their retries."

  alias Aiur.Orchestrator.SpendCap.{OutboundEvents, Record}

  @spec run(map(), Record.t(), atom()) :: term()
  def run(state, record, :stop), do: safe_call(fn -> state.stop_fun.(record.identity, :budget_exhausted) end)

  def run(state, record, :event) do
    topic = "ticket.#{record.identity.identifier}.usage.spend_cap_reached"
    payload = Record.event_payload(record)
    safe_call(fn -> OutboundEvents.publish(state.event_fun, topic, payload, record.event_id, record.identity) end)
  end

  def run(state, record, :tracker_transition) do
    safe_call(fn -> state.transition_fun.(record.identity.identifier, "budget-exhausted") end)
  end

  @spec success?(Record.t() | nil, atom(), term()) :: boolean()
  def success?(%Record{}, :stop, :ok), do: true
  def success?(%Record{event_id: event_id}, :event, {:ok, event_id, _subscribers}) when is_integer(event_id), do: true
  def success?(%Record{}, :tracker_transition, :ok), do: true
  def success?(_record, _effect, _result), do: false

  @doc "Schedules one effect retry for `key` from the calling store process."
  @spec schedule_retry(map(), term()) :: map()
  def schedule_retry(state, key) do
    if MapSet.member?(state.retrying, key) do
      state
    else
      attempt = Map.get(state.effect_retry_counts, key, 0) + 1
      delay = min(state.retry_ms * attempt, state.retry_max_ms)
      Process.send_after(self(), {:retry_spend_cap_effects, key, attempt}, delay)
      %{state | retrying: MapSet.put(state.retrying, key), effect_retry_counts: Map.put(state.effect_retry_counts, key, attempt)}
    end
  end

  @spec clear_retry(map(), term()) :: map()
  def clear_retry(state, key) do
    %{state | retrying: MapSet.delete(state.retrying, key), effect_retry_counts: Map.delete(state.effect_retry_counts, key)}
  end

  defp safe_call(fun) do
    fun.()
  rescue
    error -> {:error, {:exception, error}}
  catch
    kind, reason -> {:error, {kind, reason}}
  end
end
