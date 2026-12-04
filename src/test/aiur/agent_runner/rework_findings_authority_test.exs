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
end
