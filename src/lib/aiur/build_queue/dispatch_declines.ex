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
      claims when is_map(claims) -> %{envelope | queues: Enum.map(queues, &annotate_queue(&1, claims))}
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
    if probe && Code.ensure_loaded?(probe) && function_exported?(probe, :status, 1),
      do: probe.status(ids),
      else: :unavailable
  end

  defp annotate_queue(queue, claims) do
    %{queue | items: Enum.map(queue.items, &annotate_item(&1, claims))}
  end

  defp annotate_item(item, claims) do
    if ready?(item), do: Map.put(item, :dispatch_decline, code(claims[to_string(item.number)])), else: item
  end

  defp code({:declined, {reason, _detail}}), do: to_string(reason)
  defp code({:declined, reason}), do: to_string(reason)
  defp code(:authorization_pending), do: "authorization_pending"
  defp code(_claim), do: nil
end
