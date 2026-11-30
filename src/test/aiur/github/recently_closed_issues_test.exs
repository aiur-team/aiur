defmodule Aiur.GitHub.RecentlyClosedIssuesTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.RecentlyClosedIssues

  test "recent closures on later pages are returned while old closures and pull requests are excluded" do
    now = ~U[2026-07-15 12:00:00Z]
    eligible = issue(23, DateTime.add(now, -2, :day))
    old = issue(21, DateTime.add(now, -15, :day))
    pull = issue(22, now) |> Map.put("pull_request", %{})

    request = fn %{method: :get, url: url, caller: "ticket_intake_closed_issues"} ->
      assert %URI{path: "/repos/team/storage/issues", query: query} = URI.parse(url)
      params = URI.decode_query(query)
      assert %{"state" => "closed", "since" => since} = params
      assert since == now |> DateTime.add(-14, :day) |> DateTime.to_iso8601()

      case params["page"] do
        "1" -> {:ok, %{status: 200, body: [old, pull], headers: [{"link", "<https://api.github.com/page-two>; rel=\"next\""}]}}
        "2" -> {:ok, %{status: 200, body: [eligible]}}
      end
    end

    assert {:ok, [^eligible]} = RecentlyClosedIssues.fetch({"team", "storage"}, token: "fixture-token", now: now, request_fun: request)
  end

  defp issue(number, closed_at), do: %{"number" => number, "closed_at" => DateTime.to_iso8601(closed_at)}
end
