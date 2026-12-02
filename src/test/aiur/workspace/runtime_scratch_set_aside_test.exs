defmodule Aiur.Workspace.RuntimeScratchSetAsideTest do
  use Aiur.TestSupport

  alias Aiur.Workflow
  alias Aiur.Workspace.Provisioner

  setup do
    test_root = Aiur.TestSupport.tmp_root!("prov_runtime_scratch")
    workspace_root = Path.join(test_root, "workspaces")
    File.mkdir_p!(workspace_root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(test_root) end)
    write_workflow_file!(Workflow.workflow_file_path(), workspace_root: workspace_root)
    %{workspace_root: workspace_root, workspace: Path.join(workspace_root, "4962")}
  end

  test "moves a runtime-scratch-only workspace aside and bootstraps a fresh one", ctx do
    %{workspace: workspace, workspace_root: workspace_root} = ctx
    scratch = Path.join([workspace, ".aiur-runtime", "tmp", "aiur-test-logs-1", "run.log"])
    File.mkdir_p!(Path.dirname(scratch))
    File.write!(scratch, "scratch\n")

    assert {:ok, ^workspace, true} = Provisioner.ensure_workspace(workspace, nil, nil, "aiur/4962-runtime", nil, nil)
    refute File.exists?(Path.join(workspace, ".aiur-runtime/tmp"))

    assert [stale] = Path.wildcard(Path.join(workspace_root, "4962.stale-*"))
    assert File.read!(Path.join([stale, ".aiur-runtime", "tmp", "aiur-test-logs-1", "run.log"])) == "scratch\n"
  end

  test "quarantines an unproven non-git leftover and bootstraps a fresh workspace", ctx do
    %{workspace: workspace, workspace_root: workspace_root} = ctx
    notes = Path.join(workspace, "website/dist/notes.txt")
    File.mkdir_p!(Path.dirname(notes))
    File.write!(notes, "leftover\n")

    assert {:ok, ^workspace, true} = Provisioner.ensure_workspace(workspace, nil, nil, "aiur/4962-runtime", nil, nil)
    refute File.exists?(Path.join(workspace, "website"))

    assert [stale] = Path.wildcard(Path.join(workspace_root, "4962.stale-*"))
    assert File.read!(Path.join(stale, "website/dist/notes.txt")) == "leftover\n"
  end

  test "quarantines unproven notes, partial skills and an unsafe logs node", ctx do
    %{workspace: workspace, workspace_root: workspace_root} = ctx
    File.mkdir_p!(Path.join(workspace, ".claude/skills/aiur-agent"))
    File.write!(Path.join(workspace, ".claude/skills/aiur-agent/SKILL.md"), "partial\n")
    File.write!(Path.join(workspace, "logs"), "not a directory")

    assert {:ok, ^workspace, true} = Provisioner.ensure_workspace(workspace, nil)

    assert [stale] = Path.wildcard(Path.join(workspace_root, "4962.stale-*"))
    assert File.read!(Path.join(stale, ".claude/skills/aiur-agent/SKILL.md")) == "partial\n"
    assert File.read!(Path.join(stale, "logs")) == "not a directory"
  end

  test "never quarantines a workspace with git metadata", ctx do
    %{workspace: workspace, workspace_root: workspace_root} = ctx
    File.mkdir_p!(Path.join(workspace, ".git"))
    notes = Path.join(workspace, "notes.txt")
    File.write!(notes, "agent WIP\n")

    assert {:ok, ^workspace, false} = Provisioner.ensure_workspace(workspace, nil, nil, "aiur/4962-runtime", nil)

    assert File.read!(notes) == "agent WIP\n"
    assert Path.wildcard(Path.join(workspace_root, "4962.stale-*")) == []
  end
end
