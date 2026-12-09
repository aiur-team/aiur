defmodule Aiur.Orchestrator.PausedReservations do
  @moduledoc false

  @release_after_seconds 30 * 60

  @spec expired?(map(), DateTime.t()) :: boolean()
  def expired?(entry, now \\ DateTime.utc_now())
  def expired?(%{paused_at: %DateTime{} = paused_at}, now), do: DateTime.diff(now, paused_at, :second) >= @release_after_seconds
  def expired?(_entry, _now), do: false

  @spec summary([{term(), map()}], DateTime.t()) :: map()
  def summary(entries, now) do
    timestamps = Enum.map(entries, fn {_issue_id, entry} -> Map.get(entry, :paused_at) end)
    dated = Enum.filter(timestamps, &match?(%DateTime{}, &1))
    dated_age = age_seconds(dated, now)
    unknown_age_count = length(entries) - length(dated)

    %{
      count: length(entries),
      oldest_age_seconds: if(unknown_age_count == 0, do: dated_age),
      oldest_dated_age_seconds: dated_age,
      unknown_age_count: unknown_age_count
    }
  end

  defp age_seconds([], _now), do: nil
  defp age_seconds(timestamps, now), do: max(DateTime.diff(now, Enum.min_by(timestamps, &DateTime.to_unix/1), :second), 0)
end
