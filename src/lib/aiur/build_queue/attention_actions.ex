defmodule Aiur.BuildQueue.AttentionActions do
  @moduledoc false
  require Logger
  alias Aiur.BuildQueue.{Attention, ClaimProbe, Ordering, PendingWrites, Readiness, Settings}

  @spec execute(map(), tuple()) :: map()
  def execute(context, {:attention_resolve, key} = command) do
    if Enum.any?(context.document.latches, &(&1.key == key)),
      do: perform(context, command),
      else: context
  end

  def execute(context, command), do: perform(context, command)

  defp perform(context, {action, {cause, id}}) do
    result =
      case action do
        :attention_open ->
          Attention.open(cause, id, payload(cause, id, context),
            store: context.store,
            now_ms: context.clock.()
          )

        :attention_resolve ->
          Attention.resolve(cause, id, context.store)
      end

    subject = if id, do: "issue_id=#{id} issue_identifier=##{id}", else: "scope=system"

    if result != :ok,
      do: Logger.warning("Build queue attention failed #{subject} action=#{action}: #{inspect(result)}")

    case context.store.load() do
      {:ok, document} ->
        context = %{context | document: document}

        if match?({:error, {:store_unavailable, _}}, result),
          do: %{context | status: :store_unavailable},
          else: context

      {:error, _reason} ->
        %{context | status: :store_unavailable}
    end
  end

  defp payload({:prerequisite_failed, reason}, id, context) do
    edges = Map.get(context, :planned_edges, context.document.edges)

    active =
      for item <- context.document.items,
          match?(%{open?: true}, context.observations[item.issue_id]) and
            context.marker in context.observations[item.issue_id].labels,
          do: item.issue_id

    blocked = Ordering.dependents(edges, id) |> Enum.filter(&(&1 in active))

    started =
      case ClaimProbe.optimistic_records(Map.get(context, :claim_probe, ClaimProbe.impl())) do
        {:ok, records} ->
          records
          |> Enum.filter(fn row -> Enum.any?(row["blockers"], &(&1["id"] == id)) end)
          |> Enum.map(& &1["ticket"])
          |> Enum.uniq()
          |> Enum.sort()

        {:error, _} ->
          []
      end

    %{prerequisite: id, blocked: blocked, started: started, cause: reason}
  end

  defp payload(:dependency_changed_after_start, id, context) do
    edges = Map.get(context, :planned_edges, context.document.edges)
    item = Enum.find(context.document.items, &(&1.issue_id == id))
    queue = Enum.find(context.document.queues, &(&1.id == item.queue_id))

    opts = [
      trigger: Settings.effective_trigger(queue, context.settings),
      label_prefix: String.replace_suffix(context.todo, ":todo", ""),
      now_ms: context.clock.(),
      max_age_ms: context.observation_max_age_ms
    ]

    prerequisites =
      for edge <- edges,
          edge.dependent == id,
          Readiness.edge_verdict(context.observations[edge.prerequisite], opts) != :satisfied,
          do: edge.prerequisite

    case Enum.sort(prerequisites) do
      [prerequisite | _] -> %{ticket: id, prerequisite: prerequisite}
      [] -> %{ticket: id}
    end
  end

  defp payload(:focus_starved, nil, context), do: %{members: Map.get(context, :focus_members, [])}
  defp payload(:inputs_unavailable, nil, _context), do: %{freshness: :unknown}

  defp payload(:marker_write_stuck, id, context) do
    case Enum.find(PendingWrites.list(context.document), &(&1.issue_id == id)) do
      %{last_error: error} when not is_nil(error) -> Map.put(membership(context, id), :last_error, error)
      _ -> membership(context, id)
    end
  end

  defp payload(:member_dequeued, id, context), do: membership(context, id)
  defp payload(_cause, id, _context), do: %{ticket: id}

  defp membership(context, id) do
    with %{queue_id: queue_id} <- Enum.find(context.document.items, &(&1.issue_id == id)),
         %{name: name} <- Enum.find(context.document.queues, &(&1.id == queue_id)) do
      %{ticket: id, queue: name}
    else
      _ -> %{ticket: id}
    end
  end
end
