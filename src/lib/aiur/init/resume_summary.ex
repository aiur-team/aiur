defmodule Aiur.Init.ResumeSummary do
  @moduledoc false

  @spec prewarm_line(map() | nil) :: String.t() | nil
  def prewarm_line(nil), do: nil
  def prewarm_line(%{"enabled" => true}), do: "prewarm: enabled"
  def prewarm_line(_prewarm), do: "prewarm: declined"

  @spec alerts_line(map()) :: String.t() | nil
  def alerts_line(config) do
    case config["alerts"] do
      %{"enabled" => enabled} -> "alerts: #{enabled}"
      _ -> nil
    end
  end

  @spec format_routing(map() | term()) :: String.t()
  def format_routing(routing) when is_map(routing) do
    routing
    |> Enum.sort_by(fn {level, _} -> to_string(level) end)
    |> Enum.map_join(", ", fn {level, value} -> "#{level}:#{value |> List.wrap() |> Enum.join("|")}" end)
  end

  def format_routing(_routing), do: ""
end
