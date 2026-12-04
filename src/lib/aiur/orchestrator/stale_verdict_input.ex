defmodule Aiur.Orchestrator.StaleVerdictInput do
  @moduledoc false

  alias Aiur.AgentQueueItem
  alias Aiur.AgentQueueStore
  alias Aiur.AgentQueueStore.TargetIndex

  @spec stale?(AgentQueueStore.t(), String.t(), map()) :: boolean()
  def stale?(%AgentQueueStore{} = queue, identifier, event) when is_binary(identifier) and is_map(event) do
    with {:ok, comment_at} <- comment_created_at(event),
         %DateTime{} = verdict_at <- latest_verdict_at(queue, identifier) do
      DateTime.compare(comment_at, verdict_at) == :lt
    else
      _ -> false
    end
  end

  def stale?(_queue, _identifier, _event), do: false

  defp latest_verdict_at(queue, identifier) do
    queue
    |> TargetIndex.items_for(identifier)
    |> Enum.filter(&correlated_verdict?/1)
    |> Enum.map(& &1.inserted_at)
    |> Enum.max_by(&DateTime.to_unix(&1, :microsecond), fn -> nil end)
  end

  defp correlated_verdict?(%AgentQueueItem{
         category: :operator_message,
         action_id: action_id,
         correlation: correlation,
         inserted_at: %DateTime{}
       })
       when is_binary(action_id) and is_map(correlation) do
    is_binary(Map.get(correlation, :decision_id, Map.get(correlation, "decision_id")))
  end

  defp correlated_verdict?(_item), do: false

  defp comment_created_at(event) do
    comment = Map.get(event, :comment) || Map.get(event, "comment") || %{}

    value =
      Map.get(comment, :updated_at) || Map.get(comment, "updated_at") || Map.get(comment, :created_at) ||
        Map.get(comment, "created_at")

    case value do
      %DateTime{} = datetime ->
        {:ok, datetime}

      value when is_binary(value) ->
        case DateTime.from_iso8601(value) do
          {:ok, datetime, _offset} -> {:ok, datetime}
          _ -> :error
        end

      _ ->
        :error
    end
  end
end
