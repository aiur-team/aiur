defmodule Aiur.GitHub.Quota.CallerCeiling do
  @moduledoc false

  alias Aiur.GitHub.Quota.Attribution

  @spec check(map(), DateTime.t()) :: map()
  def check(%{windows: %{"core" => %{limit: limit, reset_at: reset}}} = state, now) do
    if DateTime.compare(now, reset) == :lt do
      # Use daemon observations only. Worker commands have separate attribution.
      caller_rows =
        %{state | shell_observations: []}
        |> Attribution.observations_in_window(now)
        |> Enum.filter(&(&1.resource == "core"))
        |> Attribution.summarize_callers(state.windows, now)

      {previous_reset, previous} = state.caller_ceiling_alerts
      alerted = if reset == previous_reset, do: previous, else: MapSet.new()
      ceiling = limit / 5
      alerted = Enum.reduce(caller_rows, alerted, &maybe_alert(&1, &2, ceiling, state.emit_fun))
      %{state | caller_ceiling_alerts: {reset, alerted}}
    else
      state
    end
  end

  def check(state, _now), do: state

  defp maybe_alert(%{caller: caller, points_per_hour: rate}, alerted, ceiling, emit) when is_number(rate) and rate > ceiling do
    if MapSet.member?(alerted, caller) do
      alerted
    else
      id = :crypto.hash(:sha256, caller) |> Base.encode16(case: :lower) |> binary_part(0, 16)
      formatted_ceiling = :erlang.float_to_binary(ceiling, decimals: 1)
      message = "GitHub Core caller #{caller} is using #{rate} points/hour (ceiling #{formatted_ceiling} points/hour)"

      case emit.("system.github.quota.core.caller_ceiling.#{id}", message: message, reason: message, severity: "warning", needs_attention: true, central: true) do
        :ok -> MapSet.put(alerted, caller)
        _unpublished -> alerted
      end
    end
  end

  defp maybe_alert(_row, alerted, _ceiling, _emit), do: alerted
end
