defmodule Aiur.RetentionTest do
  use ExUnit.Case, async: true

  alias Aiur.Config.Schema

  test "apply remains read-only unless retention is explicitly enabled and in apply mode" do
    root = Aiur.TestSupport.tmp_root!("retention-opt-in")
    logs_root = Path.join(root, "logs")
    candidate = Path.join(logs_root, "old-session")
    File.mkdir_p!(candidate)
    File.write!(Path.join(candidate, "session.log"), "old session")
    now = DateTime.add(DateTime.utc_now(), 100 * 86_400, :second)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    for retention <- [%{mode: "apply", log_days: 30}, %{enabled: true, mode: "dry_run", log_days: 30}] do
      assert {:ok, settings} =
               Schema.parse(%{
                 tracker: %{kind: "memory"},
                 workspace: %{root: Path.join(root, "workspaces")},
                 retention: retention
               })

      assert {:ok, report} =
               Aiur.Retention.apply(
                 settings: settings,
                 now: now,
                 logs_root: logs_root,
                 current_log_dir: "/elsewhere",
                 report_fun: fn -> {:ok, %{reclaimable_bytes: 0, rules: %{}, candidates: []}} end,
                 retain_auxiliary_fun: fn _path, _allowed_root, _host ->
                   send(self(), :retained_without_opt_in)
                   :ok
                 end,
                 sweep_trash_fun: fn _host ->
                   send(self(), :swept_without_opt_in)
                   :ok
                 end
               )

      assert [%{path: ^candidate, rule: :session_logs}] = report.candidates
      assert File.exists?(Path.join(candidate, "session.log"))
      refute_received :retained_without_opt_in
      refute_received :swept_without_opt_in
    end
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
