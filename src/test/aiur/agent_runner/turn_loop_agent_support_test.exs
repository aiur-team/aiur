# These cases cover GitHub support repair and PATH selection across turns.
defmodule Aiur.AgentRunner.TurnLoopAgentSupportTest do
  # #2697: a live session starts later turns without re-running before_run:
  # continuation turns, and the turn after a pause is resumed. Each turn must
  # repair the workspace's agent GitHub support before the provider is called,
  # or refuse the turn without calling the provider at all.
  use Aiur.TestSupport

  alias Aiur.AgentEnvironment
  alias Aiur.AgentGitHubGuard
  alias Aiur.AgentRunner.Handoff
  alias Aiur.AgentRunner.TurnLoop
  alias Aiur.Workspace.Provisioner

  defmodule FakeOrchestrator do
    use GenServer

    def start_link(report), do: GenServer.start_link(__MODULE__, report)

    @impl true
    def init(report), do: {:ok, report}

    @impl true
    def handle_call({:claim_next_queue_item, _identifier}, _from, report), do: {:reply, :empty, report}

    def handle_call({:consume_delivered_queue_items, identifier}, _from, report) do
      send(report, {:queue_item_consumed, identifier})
      {:reply, :ok, report}
    end

    def handle_call({:restore_delivered_queue_items, identifier}, _from, report) do
      send(report, {:queue_item_restored, identifier})
      {:reply, :ok, report}
    end

    def handle_call({:fail_delivered_queue_items, identifier, reason}, _from, report) do
      send(report, {:queue_item_failed, identifier, reason})
      {:reply, :ok, report}
    end
  end

  setup do
    test_root = Aiur.TestSupport.tmp_root!("turn-loop-agent-support")
    workspace = Path.join(test_root, "ws")
    File.mkdir_p!(workspace)
    assert :ok = Provisioner.maybe_install_agent_support(workspace, nil)
    assert AgentGitHubGuard.missing_workspace_support(workspace) == []

    identifier = "TL-2697-#{System.unique_integer([:positive])}"
    issue = %Aiur.Issue{id: "gid-#{identifier}", identifier: identifier, state: "In Progress"}
    {:ok, orchestrator} = FakeOrchestrator.start_link(self())

    on_exit(fn -> Aiur.TestCleanup.rm_rf!(test_root) end)

    %{test_root: test_root, workspace: workspace, issue: issue, orchestrator: orchestrator}
  end

  describe "a workspace that lost .aiur-runtime/bin and gh/" do
    setup %{workspace: workspace} do
      File.rm_rf!(Path.join(workspace, ".aiur-runtime/bin"))
      File.rm_rf!(AgentGitHubGuard.gh_config_dir(workspace))
      assert ".aiur-runtime/gh" in AgentGitHubGuard.missing_workspace_support(workspace)
      :ok
    end

    test "the first turn repairs it before the provider is called", ctx do
      assert {:completed, _issue} = run_first_turn(ctx, report_missing_run_turn(ctx.workspace))

      assert_receive {:provider_called, 1, []}, 1000
    end

    test "the turn after a resume repairs it before the provider is called", ctx do
      assert {:completed, _issue} = continue_after_resume(ctx, report_missing_run_turn(ctx.workspace))

      assert_receive {:provider_called, 2, []}, 1000
    end

    test "a resumed turn resolves gh from the workspace wrapper first", ctx do
      assert {:completed, _issue} = continue_after_resume(ctx, report_missing_run_turn(ctx.workspace))
      env = AgentEnvironment.workspace_env(ctx.workspace)
      assert {~c"PATH", path} = List.keyfind(env, ~c"PATH", 0)
      assert List.first(String.split(List.to_string(path), ":")) == AgentGitHubGuard.bin_dir(ctx.workspace)

      assert {resolved, 0} = System.cmd("sh", ["-c", "command -v gh"], env: Enum.map(env, fn {name, value} -> {List.to_string(name), if(value == false, do: nil, else: List.to_string(value))} end))
      assert String.trim(resolved) == Path.join(AgentGitHubGuard.bin_dir(ctx.workspace), "gh")
    end

    test "an adopted handoff repairs support before the provider resumes", ctx do
      put_active_handoff_resume()

      assert {:completed, _issue} = run_first_turn(ctx, report_missing_run_turn(ctx.workspace))
      assert_receive {:provider_called, 1, []}, 1000
    end
  end

  describe "a gh config dir replaced by a symlink" do
    setup %{workspace: workspace, test_root: test_root} do
      operator_config = Path.join(test_root, "operator-gh")
      File.mkdir_p!(operator_config)
      File.rm_rf!(AgentGitHubGuard.gh_config_dir(workspace))
      File.ln_s!(operator_config, AgentGitHubGuard.gh_config_dir(workspace))
      :ok
    end

    test "the first turn is refused without a provider call", ctx do
      assert {:error, {:agent_support_repair_failed, workspace, missing, {:agent_gh_config_dir_unavailable, _, _}}} =
               run_first_turn(ctx, refusing_run_turn())

      assert workspace == ctx.workspace
      assert ".aiur-runtime/gh" in missing
      refute_received {:provider_called, _turn, _missing}
      identifier = ctx.issue.identifier
      assert_receive {:queue_item_restored, ^identifier}, 1000
      refute_received {:queue_item_failed, ^identifier, _reason}
    end

    test "an adopted active handoff refusal restores work after stopping the session", ctx do
      put_active_handoff_resume()

      assert {:error, {:agent_support_repair_failed, _workspace, missing, _reason}} =
               run_first_turn(ctx, refusing_run_turn())

      assert ".aiur-runtime/gh" in missing
      refute_received {:provider_called, _turn, _missing}
      assert_receive {:queue_item_restored, identifier}, 1000
      assert identifier == ctx.issue.identifier
      refute_received {:queue_item_failed, ^identifier, _reason}
    end
  end

  describe "Muse first-turn transport recovery" do
    test "a managed first turn refreshes its issue before sending queued input", ctx do
      marker = "<!-- aiur:agent-conversation:owner/repo:chat -->"
      optimistic = %{blockers: [%{identifier: "123", pr_number: 9, ref: "refs/heads/aiur/123", sha: String.duplicate("a", 40)}], primary: "123", pr_base: :base_branch, started_at: DateTime.utc_now()}

      issue = %{
        ctx.issue
        | description: marker,
          selected_backend: "codex",
          selected_model: "old-model",
          optimistic_start: optimistic,
          expedite_work: "Continue quickly",
          continuation_head_ref: "branch"
      }

      fresh = %{issue | selected_backend: nil, selected_model: nil, labels: ["complexity:2"], optimistic_start: nil, expedite_work: nil, continuation_head_ref: nil}
      expected = %{fresh | optimistic_start: optimistic, expedite_work: issue.expedite_work, continuation_head_ref: issue.continuation_head_ref}
      reason = {:turn_start_failed, {:conversation_effort, :busy}}
      owner = self()

      runner = fn _session, prompt, next_issue, _opts ->
        send(owner, {:first_turn_issue, next_issue, prompt})
        {:error, reason}
      end

      assert {:error, ^reason} =
               TurnLoop.run_turns(
                 %{backend: "codex", workspace: ctx.workspace, worker_host: nil},
                 ctx.workspace,
                 issue,
                 nil,
                 [resumed: true, run_turn: runner],
                 fn [_] -> {:ok, [fresh]} end,
                 ctx.orchestrator,
                 nil,
                 1,
                 1
               )

      assert_received {:first_turn_issue, ^expected, prompt}
      assert prompt =~ "Optimistic start"
      assert_received {:queue_item_restored, _}
    end

    test "a busy effort catalogue restores a claimed first-turn message", ctx do
      reason = {:turn_start_failed, {:conversation_effort, :busy}}
      assert {:error, ^reason} = run_first_turn(ctx, fn _session, _prompt, _issue, _opts -> {:error, reason} end, "codex")
      identifier = ctx.issue.identifier
      assert_received {:queue_item_restored, ^identifier}
      refute_received {:queue_item_failed, ^identifier, _}
    end

    test "a Muse first turn completed during pause consumes its delivered work", ctx do
      {:ok, worker} =
        Task.start(fn ->
          run_first_turn(
            ctx,
            fn _session, _prompt, _issue, _opts ->
              {:paused, %{native_terminal: :completed, control: %{request_id: 71, generation: 1}}}
            end,
            "muse"
          )
        end)

      on_exit(fn -> if Process.alive?(worker), do: Process.exit(worker, :kill) end)
      identifier = ctx.issue.identifier
      assert_receive {:queue_item_consumed, ^identifier}, 1_000
      refute_received {:queue_item_restored, ^identifier}
    end

    test "pre-write closed turn/start restores the delivered work for replacement", ctx do
      assert {:error, {:turn_start_failed, :port_closed}} =
               run_first_turn(
                 ctx,
                 fn _session, _prompt, _issue, _opts ->
                   {:error, {:turn_start_failed, :port_closed}}
                 end,
                 "muse"
               )

      identifier = ctx.issue.identifier
      assert_receive {:queue_item_restored, ^identifier}, 1000
      refute_received {:queue_item_failed, ^identifier, _reason}
    end

    # Future-regression guard: this behavior already held before Muse recovery.
    test "an accepted native port exit keeps the uncertain turn failed", ctx do
      assert {:error, {:native_port_exit, 9}} =
               run_first_turn(
                 ctx,
                 fn _session, _prompt, _issue, _opts ->
                   {:error, {:native_port_exit, 9}}
                 end,
                 "muse"
               )

      identifier = ctx.issue.identifier
      assert_receive {:queue_item_failed, ^identifier, {:native_port_exit, 9}}, 1000
      refute_received {:queue_item_restored, ^identifier}
    end
  end

  defp run_first_turn(ctx, run_turn, backend \\ "claude") do
    TurnLoop.run_turns(
      %{backend: backend, workspace: ctx.workspace, worker_host: nil},
      ctx.workspace,
      ctx.issue,
      nil,
      [resumed: true, run_turn: run_turn],
      fn _ids -> {:ok, []} end,
      ctx.orchestrator,
      nil,
      1,
      1
    )
  end

  # The resume path (`wait_for_resume/3` -> `continue_after_resume/2`) starts
  # turn 2 in the same live session without re-running before_run.
  defp continue_after_resume(ctx, run_turn) do
    turn_context = %{
      workspace: ctx.workspace,
      issue: ctx.issue,
      codex_update_recipient: nil,
      opts: [run_turn: run_turn],
      issue_state_fetcher: fn _ids -> {:ok, [ctx.issue]} end,
      orchestrator: ctx.orchestrator,
      worker_host: nil,
      turn_number: 1,
      max_turns: 2
    }

    TurnLoop.continue_after_resume(turn_context, %{backend: "claude", workspace: ctx.workspace, worker_host: nil})
  end

  defp report_missing_run_turn(workspace) do
    parent = self()

    fn _session, prompt, _issue, _opts ->
      turn = if prompt =~ "continuation turn #2", do: 2, else: 1
      send(parent, {:provider_called, turn, AgentGitHubGuard.missing_workspace_support(workspace)})
      {:ok, %{session_id: "turn-#{turn}"}}
    end
  end

  defp refusing_run_turn do
    parent = self()

    fn _session, _prompt, _issue, _opts ->
      send(parent, {:provider_called, 0, :must_not_run})
      {:ok, %{session_id: "must-not-run"}}
    end
  end

  defp put_active_handoff_resume do
    Process.put(:handoff_resume, %{
      "turn_state" => Handoff.encode(%{current_turn_id: "turn-1"}),
      "turn_context" => Handoff.encode(%{prompt: "adopted provider turn"})
    })
  end
end
