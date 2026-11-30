defmodule Aiur.Orchestrator.StatusCLI.PausedReservations do
  @moduledoc false

  @spec print(map() | term()) :: :ok
  def print(%{count: count} = summary) when is_integer(count) and count > 0 do
    oldest = format_age(summary.oldest_age_seconds)
    unknown = summary.unknown_age_count
    dated = format_dated_age(summary.oldest_dated_age_seconds, unknown)

    suffix = if unknown > 0, do: " (#{unknown} unknown age; #{dated})", else: ""
    IO.puts("PAUSED RESERVATIONS #{count} oldest_age=#{oldest}#{suffix}")
    :ok
  end

  def print(_summary), do: :ok

  defp format_age(seconds) when is_integer(seconds), do: "#{seconds}s"
  defp format_age(_seconds), do: "unknown"

  defp format_dated_age(seconds, _unknown) when is_integer(seconds), do: "oldest dated #{seconds}s"
  defp format_dated_age(_seconds, _unknown), do: "no dated reservations"
end
