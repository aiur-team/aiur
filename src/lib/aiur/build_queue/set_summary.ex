defmodule Aiur.BuildQueue.SetSummary do
  @moduledoc "Set counts and admission state from reconciled item evidence."
  @terminal [:completed, :cancelled, :removed]
  @stall_after_ms 3_600_000
  alias Aiur.BuildQueue.{DispatchDeclines, Ordering}

  @doc "Returns whether a list has remained unstarted for an hour while dispatch slots are free."
  @spec stalled?(map(), integer(), non_neg_integer()) :: boolean()
  def stalled?(queue, now_ms, free_slots) when is_map(queue) and is_integer(now_ms) and is_integer(free_slots) do
    created_at = Map.get(queue, :created_at)
    items = Map.get(queue, :items, [])

    queue[:kind] == :list and free_slots > 0 and match?(%DateTime{}, created_at) and
      now_ms - DateTime.to_unix(created_at, :millisecond) >= @stall_after_ms and
      Enum.any?(items, &(&1.state not in @terminal)) and
      not Enum.any?(items, &(&1.state == :claimed))
  end

  def stalled?(_queue, _now_ms, _free_slots), do: false

  @spec decorate([map()], [String.t()]) :: [map()]
  def decorate(queues, unavailable) do
    queues =
      queues |> Enum.sort_by(&{&1.set_rank, &1.queue_id}) |> Enum.map(&counts(&1, unavailable))

    states(queues, :unavailable)
  end

  @spec select_next(map(), Aiur.BuildQueue.ClaimProbe.next_set()) :: map()
  def select_next(envelope, next_set), do: %{envelope | queues: states(envelope.queues, next_set)}

  defp states(queues, next_set) do
    Enum.map(queues, fn queue ->
      next? =
        case next_set do
          {:ok, id} -> queue.queue_id == id
          :unavailable -> nil
        end

      {state, reason} = state(queue, next?, next_set)
      Map.merge(queue, %{state: state, waiting_reason: reason, next: next?})
    end)
  end

  defp counts(queue, unavailable) do
    counts =
      if queue.queue_id in unavailable or Enum.any?(queue.items, &(&1.state == :unknown)) do
        %{ready: nil, startable: nil, started: nil, done: nil}
      else
        %{
          ready: Enum.count(queue.items, &ready?/1),
          startable: Enum.count(queue.items, &startable?/1),
          started: Enum.count(queue.items, &(&1.state == :claimed)),
          done: Enum.count(queue.items, &(&1.state in @terminal))
        }
      end

    queue
    |> Map.put(:counts, counts)
    |> Map.put(:critical_path, critical_path(queue.items, Map.get(queue, :edges, []), Map.get(queue, :open_member_ids, [])))
  end

  defp ready?(item), do: item.state in [:ready, :promoted, :overridden] and item.verdict == :ready

  defp startable?(item),
    do: ready?(item) and not Enum.any?(item.prerequisites, &(&1.verdict in [:pending, :unknown]))

  defp critical_path(items, edges, open_member_ids) do
    ids = Enum.map(items, &to_string(&1.number))
    ranks = Ordering.downstream_open(edges, open_member_ids)

    edges
    |> Enum.filter(&(&1.source == :native and &1.dependent in ids))
    |> Enum.map(fn edge ->
      {String.to_integer(edge.prerequisite), Map.get(ranks, edge.prerequisite, 0)}
    end)
    |> Enum.max_by(&elem(&1, 1), fn -> nil end)
    |> case do
      nil -> nil
      {number, count} -> %{number: number, gates: count}
    end
  end

  defp admission_reason(%{reason: "queue_set_order:" <> _ = reason}), do: reason
  defp admission_reason(_), do: nil

  defp state(queue, next?, next_set) do
    cond do
      Enum.any?(queue.items, &(&1.state == :claimed)) -> {:active, nil}
      queue.held -> {:waiting, "held"}
      queue.counts.ready == nil -> {:waiting, "readiness unknown"}
      Enum.all?(queue.items, &(&1.state in @terminal)) -> {:done, nil}
      next? -> {:next, nil}
      true -> {:waiting, waiting_reason(queue, next_set)}
    end
  end

  defp waiting_reason(queue, next_set) do
    Enum.find_value(queue.items, &admission_reason/1) ||
      waiting_cause(queue) ||
      if queue.counts.ready == nil, do: "readiness unknown", else: dispatch_wait(queue, next_set)
  end

  defp waiting_cause(queue) do
    cond do
      Enum.any?(queue.items, &(&1.reason == :parked_marker)) ->
        "parked"

      Enum.any?(queue.items, fn item ->
        item.verdict in [:unknown, :waiting] and
            Enum.any?(item.prerequisites, fn prerequisite ->
              prerequisite[:source] == :github and prerequisite[:verdict] == :unknown
            end)
      end) ->
        "GitHub dependencies unknown"

      true ->
        nil
    end
  end

  defp dispatch_wait(%{counts: %{ready: 0}}, _next_set), do: "no ready tickets"
  defp dispatch_wait(_queue, :unavailable), do: "dispatch admission unknown"
  defp dispatch_wait(queue, _next_set), do: "not admitted for dispatch: " <> DispatchDeclines.summary(queue.items)
end
