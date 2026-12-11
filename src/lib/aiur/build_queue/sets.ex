defmodule Aiur.BuildQueue.Sets do
  @moduledoc "Queue set membership and observation evidence for dispatch; no tracker reads."

  alias Aiur.BuildQueue.Settings

  @spec next_rank(map()) :: non_neg_integer()
  def next_rank(document), do: Enum.map(document.queues, & &1.rank) |> Enum.max(fn -> -1 end) |> Kernel.+(1)

  @spec snapshot(map(), [map()], Aiur.Config.Schema.t(), map() | nil) :: map()
  def snapshot(document, projections, settings, observations) do
    projected = Map.new(projections, &{&1.issue_id, &1})
    now = System.system_time(:millisecond)
    sets = Enum.map(document.queues, &set(&1, document.items, projected, observations, now)) |> Enum.sort_by(&{&1.rank, &1.id})
    queues = Map.new(document.queues, &{&1.id, &1})

    members =
      Map.new(document.items, fn item ->
        queue = queues[item.queue_id]
        {item.issue_id, %{set_id: item.queue_id, position: item.position || 0, start_trigger: (queue && queue.start_trigger) || Settings.start_trigger(settings)}}
      end)

    %{sets: sets, members: members, max_age_ms: Settings.observation_max_age_ms(settings)}
  end

  defp set(queue, items, projected, observations, now) do
    created_at_ms =
      case Map.get(queue, :created_at) do
        %DateTime{} = created_at -> DateTime.to_unix(created_at, :millisecond)
        _ -> 0
      end

    items = Enum.filter(items, &(&1.queue_id == queue.id))
    states = Enum.map(items, &Map.get(projected, &1.issue_id, %{state: :unknown}))
    unfinished = Enum.any?(states, &(&1.state not in [:completed, :cancelled, :removed]))
    observed = if is_nil(observations), do: now, else: observed_at(items, observations)

    %{
      id: queue.id,
      name: Map.get(queue, :name, queue.id),
      kind: Map.get(queue, :kind),
      created_at_ms: created_at_ms,
      rank: queue.rank,
      effort_weight: Map.get(queue, :effort_weight, 1),
      held: queue.held,
      unfinished: unfinished,
      started: Enum.any?(states, &(&1.state in [:claimed, :completed, :cancelled, :removed])),
      active: Enum.any?(states, &(&1.state == :claimed)),
      startable: Enum.any?(states, &(&1.state in [:promoted, :ready])),
      unknown: Enum.any?(states, &(&1.state == :unknown)),
      observed_at_ms: observed
    }
  end

  defp observed_at(items, observations) do
    times = Enum.map(items, fn item -> if observations[item.issue_id], do: observations[item.issue_id].observed_at_ms end)
    if nil in times, do: nil, else: Enum.min(times, fn -> nil end)
  end
end
