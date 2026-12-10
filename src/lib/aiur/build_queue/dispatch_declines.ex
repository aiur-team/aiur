defmodule Aiur.BuildQueue.DispatchDeclines do
  @moduledoc """
  Samples why dispatch has not started each ready queue member.

  Annotated items carry `dispatch_decline`: the decline code, or nil when
  dispatch recorded none. Items stay unannotated when the sample is unavailable.
  """

  @ready_states [:ready, :promoted, :overridden]

  @spec annotate(map(), module() | nil) :: map()
  def annotate(%{queues: queues} = envelope, probe) do
    ids = for queue <- queues, item <- queue.items, ready?(item), do: to_string(item.number)

    case sample(probe, ids) do
      declines when is_map(declines) -> %{envelope | queues: Enum.map(queues, &annotate_queue(&1, declines))}
      :unavailable -> envelope
    end
  end

  @doc "Names the declines behind a set's unadmitted ready members."
  @spec summary([map()]) :: String.t()
  def summary(items) do
    case Enum.filter(items, &(ready?(&1) and Map.has_key?(&1, :dispatch_decline))) do
      [] ->
        "reason unavailable"

      sampled ->
        sampled
        |> Enum.group_by(&(&1.dispatch_decline || "no decline recorded"), & &1.number)
        |> Enum.sort()
        |> Enum.map_join("; ", fn {code, numbers} -> "#{code} (#{Enum.map_join(numbers, ", ", &"##{&1}")})" end)
    end
  end

  defp ready?(item), do: item.state in @ready_states and item.verdict == :ready

  defp sample(_probe, []), do: :unavailable

  defp sample(probe, ids) do
    if probe && Code.ensure_loaded?(probe) && function_exported?(probe, :declines, 1),
      do: probe.declines(ids),
      else: :unavailable
  end

  defp annotate_queue(queue, declines) do
    %{queue | items: Enum.map(queue.items, &annotate_item(&1, declines))}
  end

  defp annotate_item(item, declines) do
    if ready?(item), do: Map.put(item, :dispatch_decline, declines[to_string(item.number)]), else: item
  end
end
