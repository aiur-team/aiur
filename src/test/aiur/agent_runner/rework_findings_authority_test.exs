defmodule Aiur.AgentRunner.ReworkFindingsAuthorityTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentRunner.ReworkFindings

  test "untrusted approved reviews do not clear authoritative blocking rounds" do
    reviews = [
      %{
        "id" => 31,
        "state" => "CHANGES_REQUESTED",
        "body" => "1. lib/still-open.ex:3 original blocker",
        "commit_id" => "head-a",
        "submitted_at" => "2026-10-01T00:00:00Z",
        "user" => %{"login" => "reviewer"},
        authoritative: true
      },
      %{
        "id" => 32,
        "state" => "APPROVED",
        "body" => "Looks good",
        "commit_id" => "head-b",
        "submitted_at" => "2026-10-02T00:00:00Z",
        "user" => %{"login" => "reviewer"},
        authoritative: false
      }
    ]

    assert {:ok, %{findings: [%{id: "1", ask: "lib/still-open.ex:3 original blocker"}]}} =
             ReworkFindings.fetch("6121",
               open_pr_fetcher: fn _ -> {:ok, %{"number" => 42, "head" => %{"sha" => "head"}}} end,
               reviews_fetcher: fn _ -> {:ok, reviews} end
             )
  end

  test "a non-blocking review clears earlier findings before a later blocking round" do
    reviews = [
      review(41, "CHANGES_REQUESTED", "1. lib/old.ex:4 resolved blocker", "2026-10-01T00:00:00Z"),
      review(42, "COMMENTED", "All blockers resolved", "2026-10-02T00:00:00Z"),
      review(43, "CHANGES_REQUESTED", "1. lib/new.ex:8 current blocker", "2026-10-03T00:00:00Z")
    ]

    assert {:ok, %{findings: [%{id: "1", ask: "lib/new.ex:8 current blocker"}]}} =
             ReworkFindings.fetch("6121",
               open_pr_fetcher: fn _ -> {:ok, %{"number" => 42, "head" => %{"sha" => "head"}}} end,
               reviews_fetcher: fn _ -> {:ok, reviews} end
             )
  end

  test "an authoritative dismissal clears earlier findings before a later blocking round" do
    reviews = [
      review(51, "CHANGES_REQUESTED", "1. lib/dismissed.ex:4 dismissed blocker", "2026-10-01T00:00:00Z"),
      review(52, "DISMISSED", "Dismissed as resolved", "2026-10-02T00:00:00Z"),
      review(53, "CHANGES_REQUESTED", "1. lib/current.ex:8 current blocker", "2026-10-03T00:00:00Z")
    ]

    assert {:ok, %{findings: [%{id: "1", ask: "lib/current.ex:8 current blocker"}]}} =
             ReworkFindings.fetch("6121",
               open_pr_fetcher: fn _ -> {:ok, %{"number" => 42, "head" => %{"sha" => "head"}}} end,
               reviews_fetcher: fn _ -> {:ok, reviews} end
             )
  end

  defp review(id, state, body, submitted_at) do
    %{
      "id" => id,
      "state" => state,
      "body" => body,
      "commit_id" => "head-#{id}",
      "submitted_at" => submitted_at,
      "user" => %{"login" => "reviewer"},
      authoritative: true
    }
  end
end
