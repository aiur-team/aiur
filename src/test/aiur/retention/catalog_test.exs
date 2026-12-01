defmodule Aiur.Retention.CatalogTest do
  use ExUnit.Case, async: true

  alias Aiur.Config.Schema
  alias Aiur.Issue
  alias Aiur.Retention.Catalog

  setup do
    root = Path.join(System.tmp_dir!(), "aiur-retention-#{System.unique_integer([:positive])}")
    workspace = Path.join([root, "owner", "repo", "42"])
    File.mkdir_p!(Path.join(workspace, ".git"))
    File.write!(Path.join(workspace, "data.bin"), String.duplicate("x", 17))
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    {:ok, root: root, workspace: workspace}
  end

  test "matches a closed tracker record and reports bytes by workspace rule", %{root: root, workspace: workspace} do
    now = ~U[2026-12-01 12:00:00Z]
    assert {:ok, settings} = Schema.parse(%{tracker: %{kind: "memory"}, workspace: %{root: root}, retention: %{closed_workspace_days: 30, newest_workspaces_per_repo: 0}})
    issue = %Issue{id: "42", identifier: "42", state: "Closed", closed_at: ~U[2026-10-01 00:00:00Z], labels: []}

    assert {:ok, report} = Catalog.report(settings: settings, now: now, fetch_issues_fun: fn ["42"] -> {:ok, [issue]} end)
    assert report.reclaimable_bytes == 17
    assert [%{path: ^workspace, rule: :closed_workspace, bytes: 17}] = report.candidates
  end

  test "tracker failure fails closed instead of inferring closed state", %{root: root} do
    assert {:ok, settings} = Schema.parse(%{tracker: %{kind: "memory"}, workspace: %{root: root}})

    assert {:error, {:tracker_unavailable, :offline}} =
             Catalog.report(settings: settings, fetch_issues_fun: fn _ids -> {:error, :offline} end)
  end

  test "same ticket number in multiple repositories is not joined to one tracker record", %{root: root} do
    second = Path.join([root, "owner", "other-repo", "42"])
    File.mkdir_p!(Path.join(second, ".git"))
    File.write!(Path.join(second, "data.bin"), "other")
    now = ~U[2026-12-01 12:00:00Z]
    assert {:ok, settings} = Schema.parse(%{tracker: %{kind: "memory"}, workspace: %{root: root}, retention: %{closed_workspace_days: 30, newest_workspaces_per_repo: 0}})
    issue = %Issue{id: "42", identifier: "42", state: "Closed", closed_at: ~U[2026-10-01 00:00:00Z], labels: []}

    assert {:ok, report} = Catalog.report(settings: settings, now: now, fetch_issues_fun: fn ["42"] -> {:ok, [issue]} end)
    assert report.candidates == []
    assert report.reclaimable_bytes == 0
  end

  test "an untracked newer workspace still counts toward the per-repository keep set", %{root: root, workspace: workspace} do
    untracked = Path.join([root, "owner", "repo", "43"])
    File.mkdir_p!(Path.join(untracked, ".git"))
    File.write!(Path.join(untracked, "newer.bin"), "new")
    File.touch!(workspace, {{2026, 12, 1}, {11, 0, 0}})
    File.touch!(untracked, {{2026, 12, 1}, {11, 1, 0}})
    now = ~U[2026-12-01 12:00:00Z]
    assert {:ok, settings} = Schema.parse(%{tracker: %{kind: "memory"}, workspace: %{root: root}, retention: %{closed_workspace_days: 30, newest_workspaces_per_repo: 1}})
    issue = %Issue{id: "42", identifier: "42", state: "Closed", closed_at: ~U[2026-10-01 00:00:00Z], labels: []}

    assert {:ok, report} =
             Catalog.report(
               settings: settings,
               now: now,
               fetch_issues_fun: fn ids ->
                 assert Enum.sort(ids) == ["42", "43"]
                 {:ok, [issue]}
               end
             )

    assert [%{path: ^workspace, rule: :closed_workspace}] = report.candidates
  end
end
