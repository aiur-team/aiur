defmodule Aiur.BuildQueue.WriteProtocol do
  @moduledoc false
  alias Aiur.BuildQueue.{Events, Offload, WriteEvidence}
  alias Aiur.BuildQueue.Model.Intent
  alias Aiur.Orchestrator.TicketTransition

  @spec attempt(map(), atom(), String.t(), map()) :: {map(), :ok | {:error, term()} | {:detached, Task.t(), Intent.t()}}
  def attempt(context, action, id, runtime) do
    intent = %Intent{
      id: Ecto.UUID.generate(),
      issue_id: id,
      action: action,
      target_labels: targets(context, action, id),
      recorded_at_ms: context.clock.(),
      preexisting_todo?: preexisting_todo?(context, action, id),
      outcome: nil
    }

    document = %{context.document | intents: context.document.intents ++ [intent]}

    case context.store.save(document) do
      :ok -> write(%{context | document: document}, intent, runtime)
      {:error, reason} -> {%{context | status: :store_unavailable}, {:error, reason}}
    end
  end

  defp preexisting_todo?(context, :mark, id) do
    context.document.intents
    |> Enum.reverse()
    |> Enum.find(&(&1.issue_id == id and &1.action == :mark))
    |> case do
      %{preexisting_todo?: true} -> true
      _ -> false
    end
  end

  defp preexisting_todo?(_context, _action, _id), do: false

  defp write(context, intent, runtime) do
    case execute(context, intent, runtime) do
      {:detached, task} -> {context, {:detached, task, intent}}
      result -> finish(context, intent, result)
    end
  end

  @doc "Records `result` for `intent` in the current document, which may have changed while the write ran."
  @spec finish(map(), Intent.t(), :ok | {:error, term()}) :: {map(), :ok | {:error, term()}}
  def finish(context, intent, result) do
    now = context.clock.()
    document = %{context.document | intents: Enum.map(context.document.intents, &settle(&1, intent, result, now))}
    document = provenance(document, intent, result, now)

    case context.store.save(document) do
      :ok ->
        Events.saved(context.document, document)
        {%{context | document: document}, result}

      {:error, reason} ->
        {%{context | document: document, status: :store_unavailable}, {:error, reason}}
    end
  end

  defp settle(%{id: id} = row, %{id: id}, :ok, now), do: %{row | outcome: :ok, completed_at_ms: now}
  defp settle(%{id: id} = row, %{id: id}, result, _now), do: %{row | outcome: result}

  # A successful marker write also settles the queue request it was made for, so the request stops gating observations.
  defp settle(%{issue_id: id, action: action, outcome: nil} = row, %{issue_id: id, action: action}, :ok, now) when action in [:mark, :unmark],
    do: %{row | outcome: :ok, completed_at_ms: now}

  defp settle(row, _intent, _result, _now), do: row

  defp execute(context, %{action: action, issue_id: id} = intent, runtime) when action in [:promote, :withdraw] do
    if WriteEvidence.fresh?(context, id), do: offload(context, intent, runtime), else: {:error, :stale_observation}
  end

  defp execute(context, intent, runtime), do: offload(context, intent, runtime)

  defp offload(%{tracker: tracker, marker: marker} = context, %{action: action, issue_id: id}, runtime),
    do: Offload.write(context, fn -> call(tracker, action, id, marker, runtime) end)

  defp call(tracker, :promote, id, _marker, _runtime), do: TicketTransition.write_state(id, "todo", writer: :build_queue, tracker: tracker, expected_state: :none)
  defp call(tracker, :withdraw, id, _marker, _runtime), do: TicketTransition.write_state(id, "unlabelled", writer: :build_queue, tracker: tracker, expected_state: "todo")
  defp call(tracker, :mark, id, marker, %{ensured?: true}), do: marker(tracker, :add, id, marker)
  defp call(tracker, :unmark, id, marker, _runtime), do: marker(tracker, :remove, id, marker)

  defp marker(tracker, action, id, label), do: TicketTransition.write_marker(id, action, label, writer: :build_queue, tracker: tracker)

  defp provenance(document, %{action: :promote, issue_id: id}, :ok, now) do
    %{document | items: Enum.map(document.items, fn item -> if item.issue_id == id, do: %{item | promoted_at: DateTime.from_unix!(now, :millisecond)}, else: item end)}
  end

  defp provenance(document, _intent, _result, _now), do: document

  defp targets(context, action, id) do
    labels =
      case context.observations[id] do
        nil -> []
        observation -> observation.labels
      end

    case action do
      :promote -> Enum.uniq(labels ++ [context.todo])
      :mark -> Enum.uniq(labels ++ [context.marker])
      :unmark -> Enum.reject(labels, &(&1 == context.marker))
      :withdraw -> Enum.reject(labels, &(&1 == context.todo))
    end
  end

  @spec classify(:ok | {:error, term()}) :: :ok | :reobserve | :paused | :retry
  def classify(:ok), do: :ok
  def classify({:error, :stale_observation}), do: :reobserve
  def classify({:error, :in_flight}), do: :reobserve
  def classify({:error, {:stale_issue_state, _, _}}), do: :reobserve
  def classify({:error, {:no_state_label_written, _}}), do: :reobserve
  def classify({:error, {:github, kind, _}}) when kind in [:rate_limited, :local_hold], do: :paused
  def classify({:error, {:aiur, :locally_held, _}}), do: :paused
  def classify({:error, {:github_api_request, reason}}), do: classify({:error, reason})
  def classify(_), do: :retry
end
