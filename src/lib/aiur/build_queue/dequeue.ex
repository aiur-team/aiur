defmodule Aiur.BuildQueue.Dequeue do
  @moduledoc "Leaves a log line and an attention before the planner removes a member, so none leaves a set silently."
  require Logger
  alias Aiur.BuildQueue.AttentionActions

  @spec announce(map(), String.t()) :: map()
  def announce(context, id) do
    Logger.warning("Build queue member dequeued issue_id=#{id} issue_identifier=##{id} reason=marker_missing #{observation(context.observations[id])}")
    AttentionActions.execute(context, {:attention_open, {:member_dequeued, id}})
  end

  defp observation(nil), do: "observation=none"
  defp observation(row), do: "observed_at_ms=#{row.observed_at_ms} open=#{row.open?} labels=#{inspect(row.labels)}"
end
