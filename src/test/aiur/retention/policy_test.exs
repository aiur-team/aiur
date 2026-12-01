defmodule Aiur.Retention.PolicyTest do
  use ExUnit.Case, async: true

  alias Aiur.Retention.Policy

  test "reports only old closed workspaces and protects newest and kept tickets" do
    now = ~U[2026-12-01 12:00:00Z]

    workspaces = [
      workspace("old-closed", "repo", "closed", ~U[2026-10-01 00:00:00Z], ~U[2026-10-01 00:00:00Z], [], 100),
      workspace("recent", "repo", "done", ~U[2026-11-30 00:00:00Z], ~U[2026-11-30 00:00:00Z], [], 200),
      workspace("open", "repo", "open", nil, ~U[2026-01-01 00:00:00Z], [], 300),
      workspace("paused", "repo", "closed", ~U[2026-10-01 00:00:00Z], ~U[2026-10-01 00:00:00Z], ["agent:paused"], 400),
      workspace("keep", "repo", "done", ~U[2026-10-01 00:00:00Z], ~U[2026-10-01 00:00:00Z], ["keep"], 500),
      workspace("parked", "repo", "closed", ~U[2026-10-01 00:00:00Z], ~U[2026-10-01 00:00:00Z], ["agent:parked"], 600)
    ]

    assert {:ok, candidates} = Policy.workspace_candidates(workspaces, now: now, closed_days: 30, newest_per_repository: 1)

    assert [%{path: "old-closed", bytes: 100, rule: :closed_workspace}] = candidates
    assert %{reclaimable_bytes: 100, rules: %{closed_workspace: 100}} = Policy.report(candidates)
  end

  test "newest workspace protection is scoped by repository" do
    workspaces = [
      workspace("repo-a-new", "repo-a", "done", ~U[2026-10-01 00:00:00Z], ~U[2026-11-30 00:00:00Z], [], 5),
      workspace("repo-a-old", "repo-a", "closed", ~U[2026-10-01 00:00:00Z], ~U[2026-10-01 00:00:00Z], [], 7),
      workspace("repo-b-new", "repo-b", "done", ~U[2026-10-01 00:00:00Z], ~U[2026-11-30 00:00:00Z], [], 9),
      workspace("repo-b-old", "repo-b", "closed", ~U[2026-10-01 00:00:00Z], ~U[2026-10-01 00:00:00Z], [], 11)
    ]

    assert {:ok, candidates} = Policy.workspace_candidates(workspaces, now: ~U[2026-12-01 12:00:00Z], closed_days: 30, newest_per_repository: 1)

    assert Enum.map(candidates, & &1.path) == ["repo-a-old", "repo-b-old"]
    assert Policy.report(candidates).reclaimable_bytes == 18
  end

  defp workspace(path, repository, state, closed_at, modified_at, labels, bytes) do
    %{path: path, repository: repository, ticket_state: state, closed_at: closed_at, modified_at: modified_at, labels: labels, bytes: bytes}
  end
end
