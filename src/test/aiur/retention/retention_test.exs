defmodule Aiur.RetentionTest do
  use ExUnit.Case, async: true

  alias Aiur.Config.Schema

  test "apply is a report-only no-op unless enabled and configured for apply" do
    workspace_root = Path.join(System.tmp_dir!(), "aiur-retention-apply-#{System.unique_integer([:positive])}")
    File.mkdir_p!(workspace_root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace_root) end)

    assert {:ok, settings} = Schema.parse(%{tracker: %{kind: "memory"}, workspace: %{root: workspace_root}})
    assert {:ok, report} = Aiur.Retention.apply(settings: settings)
    assert report.reclaimable_bytes == 0
    assert report.candidates == []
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
