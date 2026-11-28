defmodule Aiur.Orchestrator.PausedReservationAttention do
  @moduledoc false

  require Logger

  alias Aiur.Orchestrator.State

  @topic "system.dispatch.paused_reservations"
  @alert_after_seconds 30 * 60

  @spec check(State.t(), keyword()) :: State.t()
  def check(%State{} = state, opts \\ []) do
    entries = State.reserved_paused_entries(state.running)
    count = length(entries)
    age_seconds = oldest_dated_age_seconds(entries)
    active? = state.paused_reservations_alert_active?
    emit = Keyword.get(opts, :emit, &Aiur.Signal.alert/2)

    cond do
      count == 0 and active? ->
        transition(state, false, emit, "#{@topic}.resolved", resolution())

      count > 0 and not active? and is_integer(age_seconds) and age_seconds >= @alert_after_seconds ->
        transition(state, true, emit, @topic, attention(count, age_seconds))

      true ->
        state
    end
  end

  @spec oldest_age_seconds([{term(), map()}]) :: non_neg_integer() | nil
  def oldest_age_seconds([]), do: nil

  def oldest_age_seconds(entries) do
    timestamps = Enum.map(entries, fn {_issue_id, entry} -> Map.get(entry, :paused_at) end)
    dated = Enum.filter(timestamps, &match?(%DateTime{}, &1))

    if length(dated) == length(entries), do: age_seconds(dated)
  end

  defp oldest_dated_age_seconds(entries) do
    entries
    |> Enum.map(fn {_issue_id, entry} -> Map.get(entry, :paused_at) end)
    |> Enum.filter(&match?(%DateTime{}, &1))
    |> age_seconds()
  end

  defp age_seconds([]), do: nil
  defp age_seconds(timestamps), do: DateTime.diff(DateTime.utc_now(), Enum.min_by(timestamps, &DateTime.to_unix/1), :second)

  defp attention(count, age_seconds) do
    [
      message: "Paused reservations are holding dispatch slots.",
      reason: "#{count} paused reservation(s) are holding dispatch slots; oldest dated age #{age_seconds}s.",
      needs_attention: true,
      severity: "warning"
    ]
  end

  defp resolution do
    [
      message: "Paused reservations released.",
      reason: "No paused reservations remain holding dispatch slots.",
      needs_attention: false,
      severity: "info"
    ]
  end

  defp transition(state, active?, emit, topic, alert) do
    case emit.(topic, alert) do
      :ok ->
        %{state | paused_reservations_alert_active?: active?}

      {:error, reason} ->
        log_failure(reason)
        state

      other ->
        log_failure({:unexpected_result, other})
        state
    end
  rescue
    error ->
      log_failure({:raised, Exception.message(error)})
      state
  catch
    kind, reason ->
      log_failure({kind, reason})
      state
  end

  defp log_failure(reason), do: Logger.warning("paused reservation attention transition failed: #{inspect(reason)}")
end
