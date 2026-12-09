defmodule Aiur.AgentRunner.TurnPromptReworkFindingsTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentRunner.TurnPrompt
  alias Aiur.Issue

  test "fresh fixer prompt carries findings from every active review round" do
    issue = %Issue{id: "6121", identifier: "6121", title: "Fix the PR", state: "rework"}

    reviews = [
      review(11, "lib/a.ex:4 first round finding", "old", "2026-10-01T00:00:00Z"),
      review(12, "lib/b.ex:8 second round finding", "new", "2026-10-02T00:00:00Z")
    ]

    opts = [
      open_pr_fetcher: fn _ -> {:ok, %{"number" => 42, "head" => %{"sha" => "head"}}} end,
      reviews_fetcher: fn _ -> {:ok, reviews} end
    ]

    prompt = TurnPrompt.build_turn_prompt(issue, opts, 1, nil)

    assert prompt =~ "11-1. `lib/a.ex:4`"
    assert prompt =~ "12-1. `lib/b.ex:8`"
  end

  defp review(id, finding, commit_id, submitted_at) do
    %{
      "id" => id,
      "state" => "CHANGES_REQUESTED",
      "body" => "1. #{finding}",
      "commit_id" => commit_id,
      "submitted_at" => submitted_at,
      "user" => %{"login" => "reviewer"},
      authoritative: true
    }
  end
end
