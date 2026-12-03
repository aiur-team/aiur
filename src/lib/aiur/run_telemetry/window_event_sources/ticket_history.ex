defmodule Aiur.RunTelemetry.WindowEventSources.TicketHistory do
  @moduledoc false

  @search """
  query ExperimentWindowTicketHistory($scope: String!, $cursor: String) {
    search(query: $scope, type: ISSUE, first: 100, after: $cursor) {
      issueCount pageInfo { hasNextPage endCursor }
      nodes { ... on Issue { id } }
    }
  }
  """

  # GitHub can omit label and close events under search or in larger node batches.
  @detail_batch_size 10
  @detail_budget_ms 60_000
  @details """
  query ExperimentWindowTicketHistoryDetails($ids: [ID!]!) {
    nodes(ids: $ids) { ...TicketHistoryFields }
  }
  fragment TicketHistoryFields on Issue {
    id number createdAt updatedAt closedAt state
    labels(first: 100) { nodes { name } pageInfo { hasNextPage } }
    timelineItems(first: 100, itemTypes: [LABELED_EVENT, UNLABELED_EVENT, CLOSED_EVENT, REOPENED_EVENT, CROSS_REFERENCED_EVENT]) {
      pageInfo { hasNextPage }
      nodes {
        __typename
        ... on LabeledEvent { createdAt label { name } }
        ... on UnlabeledEvent { createdAt label { name } }
        ... on ClosedEvent {
          createdAt
          closer { ... on PullRequest { number mergedAt repository { nameWithOwner } } }
        }
        ... on ReopenedEvent { createdAt }
        ... on CrossReferencedEvent {
          createdAt
          source { ... on PullRequest { number createdAt mergedAt repository { nameWithOwner } } }
        }
      }
    }
  }
  """

  @spec fetch(String.t(), map(), function(), function()) :: {:ok, [map()]} | {:partial, [map()]} | {:error, :ticket_history_unavailable}
  def fetch(repo, range, pages, graph) do
    scopes = repo |> searches(range) |> Enum.map(&pages.(@search, %{"scope" => &1}))

    with {status, search_rows} when status in [:ok, :partial] <- collect(scopes, &issue_id/1) do
      ids = for %{"id" => id} <- search_rows, is_binary(id), do: id

      case collect(batches(ids, graph), &(&1["history_partial"] != true)) do
        {:ok, issues} -> {status, issues}
        result -> result
      end
    end
  end

  defp searches(repo, range) do
    scope = "repo:#{repo} is:issue"

    [
      "#{scope} created:#{range.start}..#{range.end}",
      "#{scope} created:<#{range.start} is:open",
      "#{scope} created:<#{range.start} is:closed closed:>=#{range.start}"
    ]
  end

  defp collect([], _valid), do: {:ok, []}

  defp collect(results, valid?) do
    rows = for {kind, entries} <- results, kind in [:ok, :partial], row <- entries, do: row
    partial? = Enum.any?(results, &(elem(&1, 0) != :ok)) or Enum.any?(rows, &(not valid?.(&1)))

    cond do
      Enum.all?(results, &match?({:error, _}, &1)) -> {:error, :ticket_history_unavailable}
      partial? -> {:partial, rows}
      true -> {:ok, rows}
    end
  end

  defp issue_id(%{"id" => id}), do: is_binary(id)
  defp issue_id(_row), do: false

  defp batches(ids, graph) do
    deadline = System.monotonic_time(:millisecond) + @detail_budget_ms

    ids
    |> Enum.uniq()
    |> Enum.chunk_every(@detail_batch_size)
    |> Task.async_stream(&details(graph, &1, deadline), max_concurrency: 4, timeout: 15_000, on_timeout: :kill_task)
    |> Enum.map(fn
      {:ok, result} -> result
      {:exit, reason} -> {:error, reason}
    end)
  end

  defp details(graph, ids, deadline) do
    with true <- System.monotonic_time(:millisecond) < deadline,
         {:ok, %{"data" => %{"nodes" => nodes}}, _response} when is_list(nodes) <- graph.(@details, %{"ids" => ids}) do
      issues = for %{"number" => number} = row <- nodes, is_integer(number), do: annotate(row)
      if length(issues) == length(ids), do: {:ok, issues}, else: {:partial, issues}
    else
      _error -> {:error, :details_unavailable}
    end
  rescue
    _error -> {:error, :details_unavailable}
  catch
    :exit, _reason -> {:error, :details_unavailable}
  end

  defp annotate(row), do: if(complete?(row), do: row, else: Map.put(row, "history_partial", true))

  defp complete?(%{"number" => number, "createdAt" => created} = row) when is_integer(number) and is_binary(created) do
    with %{"nodes" => nodes, "pageInfo" => %{"hasNextPage" => false}} when is_list(nodes) <- row["timelineItems"],
         %{"nodes" => labels, "pageInfo" => %{"hasNextPage" => false}} when is_list(labels) <- row["labels"] do
      Enum.all?(nodes, &complete_event?/1) and Enum.all?(labels, &is_binary(&1["name"])) and
        labels_confirmed?(nodes, labels) and state_confirmed?(nodes, row)
    else
      _error -> false
    end
  end

  defp complete?(_row), do: false

  defp labels_confirmed?(nodes, labels) do
    observed = Enum.reduce(nodes, MapSet.new(), &apply_label/2)
    observed == MapSet.new(labels, & &1["name"])
  end

  defp apply_label(%{"__typename" => "LabeledEvent", "label" => %{"name" => name}}, set), do: MapSet.put(set, name)
  defp apply_label(%{"__typename" => "UnlabeledEvent", "label" => %{"name" => name}}, set), do: MapSet.delete(set, name)
  defp apply_label(_event, set), do: set

  defp state_confirmed?(nodes, row) do
    latest = nodes |> Enum.reverse() |> Enum.find(&(&1["__typename"] in ["ClosedEvent", "ReopenedEvent"]))

    case {row["state"], latest} do
      {"OPEN", %{"__typename" => "ClosedEvent"}} -> false
      {"OPEN", _event} -> true
      {"CLOSED", %{"__typename" => "ClosedEvent", "createdAt" => event_at}} -> is_binary(row["closedAt"]) and event_at >= row["closedAt"]
      _other -> false
    end
  end

  defp complete_event?(%{"__typename" => type, "label" => %{"name" => name}, "createdAt" => at}) when type in ["LabeledEvent", "UnlabeledEvent"],
    do: is_binary(name) and is_binary(at)

  defp complete_event?(%{"__typename" => type, "createdAt" => at}) when type in ["ClosedEvent", "ReopenedEvent", "CrossReferencedEvent"], do: is_binary(at)
  defp complete_event?(_event), do: false
end
