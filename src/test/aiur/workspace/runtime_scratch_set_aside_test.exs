defmodule Aiur.Workspace.RuntimeScratchSetAsideTest do
  use Aiur.TestSupport

  alias Aiur.{AgentRunner, Issue, Workflow, Workspace}
  alias Aiur.Events.{Exchange, Publisher}
  alias Aiur.Orchestrator.{DispatchPolicy, RetryEngine, State}
  alias Aiur.Workspace.Provisioner

  setup do
    test_root = Aiur.TestSupport.tmp_root!("prov_runtime_scratch")
    workspace_root = Path.join(test_root, "workspaces")
    state_dir = Path.join(test_root, "state")
    File.mkdir_p!(workspace_root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(test_root) end)
    Aiur.TestSupport.put_runtime_state_dir!(state_dir)

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "memory",
      workspace_root: workspace_root,
      hook_after_create: "printf initialized > README.md"
    )

    %{workspace_root: workspace_root, workspace: Path.join(workspace_root, "4962"), state_dir: state_dir}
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
    %{workspace: workspace, state_dir: state_dir} = ctx
    notes = Path.join(workspace, "website/dist/notes.txt")
    File.mkdir_p!(Path.dirname(notes))
    File.write!(notes, "leftover\n")

    assert {:ok, ^workspace} = Workspace.create_for_issue("4962")
    assert File.read!(Path.join(workspace, "README.md")) == "initialized"
    refute File.exists?(notes)

    assert [retained] = Path.wildcard(Path.join(state_dir, "trash/**/4962-*/workspace/website/dist/notes.txt"))
    assert File.read!(retained) == "leftover\n"
  end

  test "quarantines unproven notes, partial skills and an unsafe logs node", ctx do
    %{workspace: workspace, state_dir: state_dir} = ctx
    File.mkdir_p!(Path.join(workspace, ".claude/skills/aiur-agent"))
    File.write!(Path.join(workspace, ".claude/skills/aiur-agent/SKILL.md"), "partial\n")
    File.write!(Path.join(workspace, "logs"), "not a directory")

    assert {:ok, ^workspace, true} = Provisioner.ensure_workspace(workspace, nil)

    assert [retained] = Path.wildcard(Path.join(state_dir, "trash/**/4962-*/workspace"))
    assert File.read!(Path.join(retained, ".claude/skills/aiur-agent/SKILL.md")) == "partial\n"
    assert File.read!(Path.join(retained, "logs")) == "not a directory"
  end

  test "never quarantines a workspace with git metadata", ctx do
    %{workspace: workspace, state_dir: state_dir} = ctx
    File.mkdir_p!(Path.join(workspace, ".git"))
    notes = Path.join(workspace, "notes.txt")
    File.write!(notes, "agent WIP\n")

    assert {:error, {:workspace_ambiguous, ^workspace, :invalid_git_checkout}} = Workspace.create_for_issue("4962")

    assert File.read!(notes) == "agent WIP\n"
    refute File.exists?(Path.join(state_dir, "trash"))
  end

  test "a blocked trash destination keeps the workspace and stops dispatch with one attention", ctx do
    %{workspace: workspace, state_dir: state_dir} = ctx
    File.mkdir_p!(workspace)
    File.mkdir_p!(state_dir)
    File.write!(Path.join(state_dir, "trash"), "Blocks the trash directory")
    notes = Path.join(workspace, "notes.txt")
    File.write!(notes, "recoverable output\n")
    identifier = "4962"
    issue = %Issue{id: identifier, identifier: identifier, title: "Workspace failure", state: "in-progress", selected_backend: "codex"}

    assert {:error, {:workspace_quarantine_failed, ^workspace, _} = failure} = Workspace.create_for_issue(issue)
    assert File.read!(notes) == "recoverable output\n"
    refute File.exists?(Path.join(workspace, "README.md"))

    assert {:terminal_policy_failure, ^failure} = exit_reason = catch_exit(AgentRunner.handle_run_error(issue, failure))
    topic = "ticket.#{identifier}.agent.attention.error-workspace_bootstrap_failure"
    Publisher.set_tracked_fn(fn _identifier -> true end)
    :ok = Exchange.subscribe(topic)
    test_pid = self()
    ref = make_ref()

    writer = fn written_identifier, state_name, _opts ->
      send(test_pid, {:state_write, written_identifier, state_name})
      {:error, :tracker_unavailable}
    end

    state = %State{
      running: %{identifier => %{ref: ref, identifier: identifier, started_at: DateTime.utc_now(), terminal_policy_state_writer: writer}},
      last_polled_issues: %{identifier => issue},
      claimed: MapSet.new([identifier])
    }

    assert {:noreply, stopped} = RetryEngine.handle_agent_down(state, ref, exit_reason)
    refute Map.has_key?(stopped.running, identifier)
    refute MapSet.member?(stopped.claimed, identifier)
    assert stopped.retry_attempts == %{}
    active = MapSet.new(["in-progress", "todo"])
    assert {:skip, :workspace_bootstrap_failure} = DispatchPolicy.dispatch_candidate_decision(issue, stopped, active, MapSet.new(), MapSet.new())
    assert :dispatch = DispatchPolicy.dispatch_candidate_decision(%{issue | state: "todo"}, stopped, active, MapSet.new(), MapSet.new())
    assert_received {:state_write, ^identifier, "error"}
    assert_receive {:event, %{topic: ^topic} = event}, 500
    assert event["message"] =~ workspace
    refute_received {:event, %{topic: ^topic}}
  end
end
