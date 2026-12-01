defmodule Aiur.RetentionTest do
  use ExUnit.Case, async: true

  alias Aiur.Config.Schema

  test "purge removes expired retention entries but preserves unrelated trash" do
    root = Path.join(System.tmp_dir!(), "aiur-retention-purge-#{System.unique_integer([:positive])}")
    now = DateTime.add(DateTime.utc_now(), 100 * 86_400, :second)
    timestamp = DateTime.to_unix(DateTime.add(now, -15 * 86_400, :second), :millisecond)
    owned = Path.join(root, "aiur-retention-item-#{timestamp}-closed_workspace-42-deadbeef00")
    unrelated = Path.join(root, "user-trash")
    File.mkdir_p!(owned)
    File.write!(Path.join(owned, "data"), "old")
    File.mkdir_p!(unrelated)
    File.write!(Path.join(unrelated, "data"), "keep")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    assert {:ok, [^owned]} = Aiur.Retention.purge_expired(root, 14, now)
    refute File.exists?(owned)
    assert File.exists?(unrelated)
  end

  test "purge preserves entries whose quarantine timestamp is malformed" do
    root = Path.join(System.tmp_dir!(), "aiur-retention-malformed-#{System.unique_integer([:positive])}")
    malformed = Path.join(root, "aiur-retention-item-old-closed_workspace-42")
    File.mkdir_p!(malformed)
    File.write!(Path.join(malformed, "data"), "keep")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    assert {:ok, []} = Aiur.Retention.purge_expired(root, 14, DateTime.add(DateTime.utc_now(), 100 * 86_400, :second))
    assert File.exists?(Path.join(malformed, "data"))
  end

  test "apply gives newly quarantined old data a full hold period" do
    root = Path.join(System.tmp_dir!(), "aiur-retention-apply-#{System.unique_integer([:positive])}")
    prewarm_root = Path.join(root, "prewarm")
    workspace_root = Path.join(root, "workspaces")
    logs_root = Path.join(root, "logs")
    quarantine = Path.join(root, "trash")
    source = Path.join([prewarm_root, "owner", "repo", "latest"])
    File.mkdir_p!(source)
    old_file = Path.join(source, "base")
    File.write!(old_file, "old base")
    File.touch!(old_file, {{2020, 1, 1}, {0, 0, 0}})
    File.touch!(source, {{2020, 1, 1}, {0, 0, 0}})
    now = ~U[2026-12-01 12:00:00Z]
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    assert {:ok, settings} =
             Schema.parse(%{
               tracker: %{kind: "memory"},
               workspace: %{root: workspace_root},
               retention: %{prewarm_days: 30, quarantine_dir: quarantine, trash_days: 14}
             })

    assert {:ok, report} =
             Aiur.Retention.apply(
               settings: settings,
               now: now,
               workspace_root: workspace_root,
               logs_root: logs_root,
               current_log_dir: Path.join(logs_root, "current"),
               prewarm_root: prewarm_root,
               fetch_issues_fun: fn _ids -> {:ok, []} end
             )

    assert [%{source: ^source, target: target}] = report.quarantined
    assert report.permanently_removed == []
    assert File.exists?(Path.join(target, "base"))
    refute File.exists?(source)
  end

  test "apply moves safe auxiliary candidates into shared trash and sweeps through the shared handler" do
    workspace_root = Path.join(System.tmp_dir!(), "aiur-retention-apply-#{System.unique_integer([:positive])}")
    logs_root = Path.join(workspace_root, "logs")
    candidate = Path.join(logs_root, "old-session")
    File.mkdir_p!(candidate)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace_root) end)

    assert {:ok, settings} =
             Schema.parse(%{
               tracker: %{kind: "memory"},
               workspace: %{root: workspace_root},
               retention: %{enabled: true, mode: "apply", log_days: 0}
             })

    parent = self()

    assert {:ok, report} =
             Aiur.Retention.apply(
               settings: settings,
               logs_root: logs_root,
               current_log_dir: "/elsewhere",
               report_fun: fn ->
                 {:ok, %{reclaimable_bytes: 7, rules: %{session_logs: 7}, candidates: [%{path: candidate, rule: :session_logs, bytes: 7}]}}
               end,
               retain_auxiliary_fun: fn ^candidate, ^logs_root, nil ->
                 send(parent, :retained_in_shared_trash)
                 :ok
               end,
               sweep_trash_fun: fn nil ->
                 send(parent, :shared_trash_swept)
                 :ok
               end
             )

    assert report.reclaimable_bytes == 7
    assert_received :retained_in_shared_trash
    assert_received :shared_trash_swept
  end
end
