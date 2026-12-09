defmodule Aiur.ProviderMeterProbe.WorstAccount do
  @moduledoc "Picks the account a per-account provider summary speaks for: the most used one that answered."

  @doc "`{name, reading, summary_label}` for the worst answering account, or `nil` when none answered."
  @spec pick([{String.t(), {:ok, map()} | {:error, term()}}]) :: {String.t(), map(), String.t()} | nil
  def pick(results) do
    successful = for {name, {:ok, reading}} <- results, do: {name, reading}

    case Enum.max_by(successful, fn {_name, reading} -> used_percent(reading) end, fn -> nil end) do
      {name, reading} -> {name, reading, label(name, length(successful), length(results))}
      nil -> nil
    end
  end

  defp label(name, total, total), do: "worst of #{total} accounts · #{name}"
  defp label(name, observed, total), do: "#{name} · #{observed}/#{total} accounts observed"

  defp used_percent(%{windows: windows}) when is_list(windows) do
    case Enum.find(windows, &(&1.window == "seven_day")) do
      %{used_percent: percent} when is_number(percent) -> percent
      _ -> windows |> Enum.map(& &1.used_percent) |> Enum.filter(&is_number/1) |> Enum.max(fn -> -1 end)
    end
  end

  defp used_percent(reading), do: Map.get(reading, :used_percent, -1)
end
