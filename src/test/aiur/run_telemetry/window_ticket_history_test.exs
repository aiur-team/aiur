defmodule Aiur.RunTelemetry.WindowTicketHistoryTest do
  use ExUnit.Case, async: true

  alias Aiur.RunTelemetry

  @range %{start: "2026-10-08T00:00:00Z", end: "2026-10-15T00:00:00Z"}

  test "loads the creation cohort and both carry-in scopes through the window source" do
    request = fn
      %{caller: "experiment_window_events", body: %{"query" => query, "variables" => %{"scope" => scope} = vars}} ->
        refute query =~ "timelineItems"

        case {scope, vars["cursor"]} do
          {"repo:owner/repo is:issue created:2026-10-08T00:00:00Z..2026-10-15T00:00:00Z", nil} -> page([3], "next")
          {"repo:owner/repo is:issue created:2026-10-08T00:00:00Z..2026-10-15T00:00:00Z", "next"} -> page(Enum.to_list(4..11))
          {"repo:owner/repo is:issue created:<2026-10-08T00:00:00Z is:open", nil} -> page([1])
          {"repo:owner/repo is:issue created:<2026-10-08T00:00:00Z is:closed closed:>=2026-10-08T00:00:00Z", nil} -> page([2])
        end

      %{caller: "experiment_window_events", body: %{"query" => query, "variables" => %{"ids" => ids}}} ->
        assert query =~ "nodes(ids: $ids)"
        assert query =~ "CROSS_REFERENCED_EVENT"
        assert query =~ "closer { ... on PullRequest"
        assert length(ids) <= 10
        details(Enum.map(ids, &issue(String.to_integer(&1))))
    end

    assert {%{"ticket_history" => rows}, []} = fetch(request)
    assert Enum.map(rows, & &1["number"]) == Enum.to_list(3..11) ++ [1, 2]
  end

  test "retains returned issues and reports incomplete when an issue timeline hits its limit" do
    truncated = put_in(issue(3), ["timelineItems", "pageInfo", "hasNextPage"], true)

    request = fn
      %{body: %{"variables" => %{"scope" => scope}}} -> if scope =~ "created:2026", do: page([3]), else: page([])
      %{body: %{"variables" => %{"ids" => ["3"]}}} -> details([truncated])
    end

    assert {%{"ticket_history" => [issue], "ticket_history_partial" => true}, ["github"]} = fetch(request)
    assert issue == Map.put(truncated, "history_partial", true)
  end

  test "marks a timeline partial when the current labels or closed state lack matching events" do
    closed = Map.merge(issue(3), %{"state" => "CLOSED", "closedAt" => "2026-10-09T00:00:00Z"})
    labeled = put_in(issue(4), ["labels", "nodes"], [%{"name" => "agent:todo"}])

    request = fn
      %{body: %{"variables" => %{"scope" => scope}}} -> if scope =~ "created:2026", do: page([3, 4]), else: page([])
      %{body: %{"variables" => %{"ids" => ["3", "4"]}}} -> details([closed, labeled])
    end

    assert {%{"ticket_history" => [closed_result, labeled_result], "ticket_history_partial" => true}, ["github"]} = fetch(request)
    assert closed_result == Map.put(closed, "history_partial", true)
    assert labeled_result == Map.put(labeled, "history_partial", true)
  end

  defp fetch(request) do
    RunTelemetry.window_event_sources("owner/repo", %{"include_sources" => ["ticket_history"]}, @range, token: "test-gh-token", request_fun: request)
  end

  defp issue(number) do
    %{
      "number" => number,
      "createdAt" => "2026-10-08T00:00:00Z",
      "state" => "OPEN",
      "closedAt" => nil,
      "labels" => %{"nodes" => [], "pageInfo" => %{"hasNextPage" => false}},
      "timelineItems" => %{"nodes" => [], "pageInfo" => %{"hasNextPage" => false}}
    }
  end

  defp page(numbers, cursor \\ nil) do
    results = %{"nodes" => Enum.map(numbers, &%{"id" => to_string(&1)}), "pageInfo" => %{"hasNextPage" => cursor != nil, "endCursor" => cursor}}
    {:ok, %{status: 200, body: %{"data" => %{"search" => results}}}}
  end

  defp details(rows), do: {:ok, %{status: 200, body: %{"data" => %{"nodes" => rows}}}}
end
