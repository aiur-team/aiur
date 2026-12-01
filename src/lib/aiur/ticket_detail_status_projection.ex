defmodule Aiur.TicketDetail.StatusProjection do
  @moduledoc false

  @spec status(map(), [map()]) :: String.t()
  def status(%{"state" => "closed"}, _commands), do: "done"

  def status(raw, commands) do
    cond do
      waiting_on_creator?(commands) -> "waiting_on_creator"
      label_status(raw) -> label_status(raw)
      true -> "working"
    end
  end

  defp waiting_on_creator?(commands) do
    Enum.any?(commands, fn command -> command["state"] in ["pending", "escalated"] end)
  end

  defp label_status(%{"labels" => labels}) when is_list(labels) do
    names = Enum.map(labels, &Map.get(&1, "name", ""))

    cond do
      "agent:blocked" in names or "agent:paused-blocked" in names -> "blocked"
      "agent:rework" in names -> "rework"
      "agent:human-review" in names -> "human_review"
      "agent:ci-wait" in names -> "ci_wait"
      "agent:error" in names -> "error"
      "agent:todo" in names -> "queued"
      true -> nil
    end
  end

  defp label_status(_raw), do: nil
end
