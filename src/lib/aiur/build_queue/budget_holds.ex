defmodule Aiur.BuildQueue.BudgetHolds do
  @moduledoc "Names an active GitHub budget hold wherever the queue view would otherwise read as unexplained."

  @explained ["not admitted for dispatch", "GitHub dependencies unknown", "readiness unknown"]

  @spec annotate(map(), [%{resource: String.t(), reset_at: DateTime.t()}]) :: map()
  def annotate(envelope, []), do: envelope

  def annotate(envelope, holds) do
    note = "GitHub budget hold " <> Enum.map_join(holds, ", ", &"#{&1.resource} until #{DateTime.to_iso8601(&1.reset_at)}")

    envelope
    |> Map.put(:github_budget_hold, note)
    |> Map.update(:queues, [], fn queues -> Enum.map(queues, &queue(&1, note)) end)
  end

  defp queue(queue, note) do
    queue = Map.update(queue, :items, [], fn items -> Enum.map(items, &item(&1, note)) end)

    case queue do
      %{waiting_reason: reason} when is_binary(reason) ->
        if String.starts_with?(reason, @explained), do: %{queue | waiting_reason: "#{reason}; #{note}"}, else: queue

      _ ->
        queue
    end
  end

  defp item(item, note) do
    Map.update(item, :prerequisites, [], fn prerequisites -> Enum.map(prerequisites, &prerequisite(&1, note)) end)
  end

  defp prerequisite(%{source: :github, verdict: :unknown, description: description} = prerequisite, note),
    do: %{prerequisite | description: "#{description}; #{note}"}

  defp prerequisite(prerequisite, _note), do: prerequisite
end
