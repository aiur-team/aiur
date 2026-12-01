defmodule Aiur.OverlapReviewer.TicketCorpusTest do
  use ExUnit.Case, async: true

  alias Aiur.OverlapReviewer.TicketCorpus

  test "find reports a different gateway repository's active ticket with its PR and labels" do
    now = System.system_time(:millisecond)
    proposal = %{repository: "owner/core", title: "Archive upload retries", body: "", paths: ["src/archive.ts"]}

    live = [
      %{
        "repo" => "owner/storage",
        "branch" => "work/archive",
        "head" => "abc",
        "pr" => 51,
        "tickets" => [42],
        "running" => [42],
        "machine" => "storage-host",
        "title_terms" => ["archive", "upload", "retries"],
        "planned_paths" => [],
        "paths" => ["src/archive.ts"],
        "components" => [],
        "observed_at" => now
      }
    ]

    read = fn
      "owner/core", _ -> {:ok, [%{"number" => 42, "title" => "Unrelated work", "state" => "open", "labels" => []}]}
      "owner/storage", _ -> {:ok, [%{"number" => 42, "title" => "Archive upload retries", "state" => "open", "labels" => [%{"name" => "agent:in-progress"}]}]}
    end

    stale = hd(live) |> Map.merge(%{"repo" => "owner/stale", "machine" => "old-host", "observed_at" => now - 11 * 60_000})

    assert {:ok, [%{repository: "owner/storage", number: 42, machine: "storage-host", pr: 51, in_work: true, labels: ["agent:in-progress"], evidence: evidence}]} =
             TicketCorpus.find(proposal, read_issues: read, live_rows: [stale | live], projects: [], manifest: [])

    assert %{live_paths: ["src/archive.ts"]} = evidence
  end
end
