defmodule Aiur.Tracker.AgentWorkpad do
  @moduledoc "Identifies worker workpad comments and extracts their checklist."

  @spec workpad?(term()) :: boolean()
  def workpad?(body) when is_binary(body), do: String.starts_with?(String.trim_leading(body), "## Agent Workpad")
  def workpad?(_body), do: false

  @spec checklist(term()) :: %{done: non_neg_integer(), total: pos_integer(), next_step: String.t() | nil} | nil
  def checklist(body) do
    if workpad?(body) do
      ~r/^\s*[-*]\s+\[([ xX])\]\s+(.+)$/mu
      |> Regex.scan(body, capture: :all_but_first)
      |> summarize()
    end
  end

  defp summarize([]), do: nil

  defp summarize(rows) do
    done = Enum.count(rows, fn [mark, _step] -> mark != " " end)
    next_step = Enum.find_value(rows, fn [mark, step] -> if mark == " ", do: step end)
    %{done: done, total: length(rows), next_step: next_step}
  end
end
