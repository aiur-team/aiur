defmodule Aiur.Events.AgentWorkpadProgress do
  @moduledoc """
  Parses only the safe checklist facts needed for ticket progress.
  """

  alias Aiur.Tracker.AgentWorkpad

  @phases ~w(plan work review pr ci merge)
  @bands %{"plan" => {0, 15}, "work" => {15, 70}, "review" => {70, 80}, "pr" => {80, 85}, "ci" => {85, 95}, "merge" => {95, 100}}

  @spec parse(term()) :: map() | nil
  def parse(body) do
    case AgentWorkpad.checklist(body) do
      %{done: done, total: total, next_step: next_step} -> progress(next_step, phase(body), done, total)
      nil -> nil
    end
  end

  defp progress(next_step, phase, done, total) do
    step = row_step(next_step, phase)
    {start, finish} = Map.fetch!(@bands, phase)
    percent = start + div((finish - start) * done, total)

    %{percent: percent, step: step, phase: phase, source: "checklist", done: done, total: total}
  end

  defp phase(body) do
    case Regex.run(~r/^\s*[-*]\s*Phase:\s*(plan|work|review|pr|ci|merge)\s*$/im, body, capture: :all_but_first) do
      [phase] when phase in @phases -> phase
      _ -> "work"
    end
  end

  defp row_step(nil, phase), do: "#{String.capitalize(phase)} phase complete"
  defp row_step(step, _phase), do: step |> String.replace(~r/[\r\n\t]+/u, " ") |> String.trim() |> String.slice(0, 120)
end
