defmodule Aiur.AgentRunner.TurnLoopNoChangeTest do
  use Aiur.TestSupport

  alias Aiur.AgentRunner.{ToolExecutor, TurnLoop}
  alias Aiur.Issue
  alias Aiur.TestSupport.WorkflowFiles
  alias Aiur.Workspace.Provisioner

  defmodule FakeOrchestrator do
    use GenServer

    def start_link, do: GenServer.start_link(__MODULE__, nil)

    @impl true
    def init(state), do: {:ok, state}

    @impl true
    def handle_call({:claim_next_queue_item, _identifier}, _from, state), do: {:reply, :empty, state}
    def handle_call({:control_capabilities, _identifier}, _from, state), do: {:reply, {:ok, %{queue_depth: 0}}, state}
    def handle_call({:consume_delivered_queue_items, _identifier}, _from, state), do: {:reply, :ok, state}
    def handle_call({:restore_delivered_queue_items, _identifier}, _from, state), do: {:reply, :ok, state}
  end

  @moduletag :r7_characterization

  test "main TurnLoop tool verifies commits against configured base without daemon environment fallback" do
    parent = self()
    identifier = "TL-no-change-#{System.unique_integer([:positive])}"
    issue = %Issue{id: "gid-#{identifier}", identifier: identifier, state: "in-progress", labels: ["agent:in-progress", "creator-facing"]}

    fixture_root = Aiur.TestSupport.tmp_root!("turn-loop-no-change")
    workspace = Path.join(fixture_root, "workspace")
    origin = Path.join(fixture_root, "origin.git")
    config_root = Aiur.TestSupport.tmp_root!("turn-loop-no-change-config")
    config_path = Aiur.TestSupport.prepare_workflow_file_path!(config_root)
    original_config_path = Aiur.Workflow.workflow_file_path()
    original_base = System.get_env("AIUR_BASE_BRANCH")

    on_exit(fn ->
      Aiur.Workflow.set_workflow_file_path(original_config_path)
      :ok = Aiur.WorkflowStore.force_reload()
      if original_base, do: System.put_env("AIUR_BASE_BRANCH", original_base), else: System.delete_env("AIUR_BASE_BRANCH")
      Aiur.TestCleanup.rm_rf!(fixture_root)
      Aiur.TestCleanup.rm_rf!(config_root)
    end)

    File.mkdir_p!(workspace)
    assert :ok = Provisioner.maybe_install_agent_support(workspace, nil)

    WorkflowFiles.write_workflow_file!(config_path,
      tracker_kind: "memory",
      tracker_base_branch: "integration",
      tracker_active_states: ["todo", "in-progress", "rework"]
    )

    Aiur.Workflow.set_workflow_file_path(config_path)
    :ok = Aiur.WorkflowStore.force_reload()
    Process.put(:memory_tracker_recipient, self())
    Application.put_env(:aiur, :memory_tracker_issues, [issue])

    setup_git_remote!(workspace, origin)
    on_base_commit = git!(workspace, ["rev-parse", "HEAD"])
    outside_commit = make_unrelated_commit!(workspace)
    System.delete_env("AIUR_BASE_BRANCH")

    {:ok, orchestrator} = FakeOrchestrator.start_link()

    run_turn = fn _session, _prompt, _issue, opts ->
      executor = Keyword.fetch!(opts, :tool_executor)

      accepted =
        ToolExecutor.execute(
          executor,
          "aiur_finish_no_change",
          %{"commit" => on_base_commit, "command" => "git show", "output" => "verified"},
          "turn-loop-no-change-on-base"
        )

      rejected =
        ToolExecutor.execute(
          executor,
          "aiur_finish_no_change",
          %{"commit" => outside_commit, "command" => "git show", "output" => "verified"},
          "turn-loop-no-change-off-base"
        )

      send(parent, {:tool_results, accepted, rejected})
      {:ok, %{session_id: "turn-loop-no-change"}}
    end

    result =
      TurnLoop.run_turns(
        %{backend: "codex", thread_id: "turn-loop-no-change", workspace: workspace, worker_host: nil},
        workspace,
        issue,
        nil,
        [
          resumed: true,
          run_turn: run_turn,
          workspace_probe: fn _workspace, _worker_host -> {:ok, "changed"} end,
          max_consecutive_noop_turns: 3,
          noop_floor_ms: 0,
          noop_backoff_ms: 0,
          open_pr_fetcher: fn _ -> {:ok, nil} end
        ],
        fn _ids -> {:ok, [%{issue | state: "human-review", labels: ["agent:human-review", "creator-facing"]}]} end,
        orchestrator,
        nil,
        1,
        1
      )

    assert match?({:completed, _}, result)
    assert_received {:tool_results, %{"success" => true}, %{"success" => false, "output" => rejected_output}}
    assert Jason.decode!(rejected_output)["error"]["reason"] == "no_change_commit_not_on_current_base"
    assert_received {:memory_tracker_comment, ^identifier, comment}
    assert comment =~ on_base_commit
    refute comment =~ outside_commit
    assert_received {:memory_tracker_state_update, ^identifier, "human-review"}
  end

  defp setup_git_remote!(workspace, origin) do
    {_, 0} = System.cmd("git", ["init", "--bare", "--initial-branch=integration", origin])
    git!(workspace, ["init", "--initial-branch=integration"])
    git!(workspace, ["config", "user.name", "Aiur Tests"])
    git!(workspace, ["config", "user.email", "tests@example.invalid"])
    File.write!(Path.join(workspace, "fix.txt"), "verified on integration\n")
    git!(workspace, ["add", "fix.txt"])
    git!(workspace, ["commit", "-m", "Add verified fix"])
    git!(workspace, ["remote", "add", "origin", origin])
    git!(workspace, ["push", "--set-upstream", "origin", "integration"])
  end

  defp make_unrelated_commit!(workspace) do
    tree = git!(workspace, ["rev-parse", "HEAD^{tree}"])
    git!(workspace, ["commit-tree", tree, "-m", "Create unrelated commit"])
  end

  defp git!(workspace, args) do
    {output, 0} = System.cmd("git", ["-C", workspace | args], stderr_to_stdout: true)
    String.trim(output)
  end
end
