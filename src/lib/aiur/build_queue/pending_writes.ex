defmodule Aiur.BuildQueue.PendingWrites do
  @moduledoc "Queue marker writes that have not succeeded yet, derived from the durable intents."
  alias Aiur.BuildQueue.ListCommands

  @stuck_attempts 5
  @stuck_after_ms 600_000

  @type t :: %{issue_id: String.t(), action: :mark | :unmark, since_ms: non_neg_integer(), attempts: non_neg_integer(), last_error: String.t() | nil}

  @spec list(map()) :: [t()]
  def list(document) do
    history = document.intents |> Enum.filter(&(&1.action in [:mark, :unmark])) |> Enum.reverse() |> Enum.group_by(& &1.issue_id)
    Enum.map(ListCommands.pending(document), fn {action, id} -> summary(action, id, Map.fetch!(history, id)) end)
  end

  @spec stuck?(t(), integer()) :: boolean()
  def stuck?(write, now_ms), do: write.attempts >= @stuck_attempts or now_ms - write.since_ms >= @stuck_after_ms

  # `newest_first` is the ticket's marker history; the pending run ends at the last success or change of direction.
  defp summary(action, id, newest_first) do
    run = Enum.take_while(newest_first, &(&1.action == action and &1.outcome != :ok))
    errors = for %{outcome: {:error, reason}} <- run, do: reason

    %{
      issue_id: id,
      action: action,
      since_ms: run |> Enum.map(& &1.recorded_at_ms) |> Enum.min(),
      attempts: length(errors),
      last_error: describe(errors)
    }
  end

  defp describe([]), do: nil
  defp describe([reason | _]), do: reason |> inspect(limit: 5, printable_limit: 120) |> String.slice(0, 200)
end
