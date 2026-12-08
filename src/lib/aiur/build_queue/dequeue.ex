defmodule Aiur.BuildQueue.Dequeue do
  @moduledoc "Leaves a log line and an attention before the planner removes a member, so none leaves a set silently."
  require Logger
  alias Aiur.BuildQueue.{Attention, AttentionActions}

  @spec announce(map(), String.t()) :: map()
  def announce(context, id) do
    row = context.observations[id]
    closed? = match?(%{open?: false}, row)
    Logger.warning("Build queue member dequeued issue_id=#{id} issue_identifier=##{id} reason=#{if closed?, do: "closed", else: "marker_missing"} #{observation(row)}")
    if closed?, do: closed(context, id), else: AttentionActions.execute(context, {:attention_open, {:member_dequeued, id}})
  end

  # A closed ticket cannot be queued again, so its notice is not latched: nothing could ever resolve it.
  defp closed(context, id) do
    result = Attention.transient(:member_dequeued, id, %{ticket: id, cause: :not_planned})
    if result != :ok, do: Logger.warning("Build queue attention failed issue_id=#{id} issue_identifier=##{id}: #{inspect(result)}")
    context
  end

  defp observation(nil), do: "observation=none"
  defp observation(row), do: "observed_at_ms=#{row.observed_at_ms} open=#{row.open?} labels=#{inspect(row.labels)}"
end
