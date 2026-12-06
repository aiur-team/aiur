defmodule Aiur.AgentRunner.TurnLoopNoopFloorTest do
  # #8746: the no-change cap needs a wall-clock floor and no live background work.
  use Aiur.TestSupport

  alias Aiur.AgentRunner.TurnLoop
  alias Aiur.Workspace.Provisioner

  defmodule FakeOrchestrator do
    use GenServer

    def start_link(report), do: GenServer.start_link(__MODULE__, report)

    @impl true
    def init(report), do: {:ok, report}
    @impl true
    def handle_call({:claim_next_queue_item, _identifier}, _from, report), do: {:reply, :empty, report}
    def handle_call({:control_capabilities, _identifier}, _from, report), do: {:reply, {:ok, %{queue_depth: 0}}, report}

    def handle_call({:consume_delivered_queue_items, _identifier}, _from, report), do: {:reply, :ok, report}
    def handle_call({:restore_delivered_queue_items, _identifier}, _from, report), do: {:reply, :ok, report}
    def handle_call({:fail_delivered_queue_items, _identifier, _reason}, _from, report), do: {:reply, :ok, report}
  end

  setup do
    test_root = Aiur.TestSupport.tmp_root!("turn-loop-noop-floor")
    workspace = Path.join(test_root, "ws")
    File.mkdir_p!(workspace)
    assert :ok = Provisioner.maybe_install_agent_support(workspace, nil)

    # Pick a state the workflow config actually treats as active, so the loop's
    # decision is made by the no-op bound rather than by an inactive label.
    active_state = Enum.at(Aiur.Config.settings!().tracker.active_states, 0)

    identifier = "TL-2806-#{System.unique_integer([:positive])}"

    issue = %Aiur.Issue{
      id: "gid-#{identifier}",
      identifier: identifier,
      state: active_state,
      labels: ["agent:#{active_state}"]
    }

    {:ok, orchestrator} = FakeOrchestrator.start_link(self())

    on_exit(fn -> Aiur.TestCleanup.rm_rf!(test_root) end)

    %{test_root: test_root, workspace: workspace, issue: issue, orchestrator: orchestrator}
  end

  describe "the no-change cap floor" do
    test "no error while the wall-clock floor has not elapsed", ctx do
      assert_keeps_waiting(ctx, noop_floor_ms: 3_600_000)
    end

    test "no error while a background process is live", ctx do
      assert_keeps_waiting(ctx, noop_floor_ms: 0, background_probe: fn _w, _h -> true end)
    end

    test "a background process cannot hold a stalled worker past the ceiling", ctx do
      use_memory_tracker!(self())
      issue = %{ctx.issue | state: "in-progress", labels: ["agent:in-progress"]}

      assert {:completed, %{state: "error"}} =
               run_loop(%{ctx | issue: issue},
                 run_turn: fn _s, _p, _i, _o -> {:ok, %{session_id: "noop-ceiling"}} end,
                 max_turns: nil,
                 workspace_probe: unchanging_probe(),
                 max_consecutive_noop_turns: 2,
                 background_probe: fn _workspace, _host -> true end,
                 noop_ceiling_ms: 0,
                 noop_backoff_ms: 0,
                 open_pr_fetcher: fn _ -> {:ok, nil} end
               )
    end

    test "errors a genuine stall once cap and floor are met", ctx do
      use_memory_tracker!(self())
      issue = %{ctx.issue | state: "in-progress", labels: ["agent:in-progress"]}

      assert {:completed, %{state: "error"}} =
               run_loop(%{ctx | issue: issue},
                 run_turn: fn _s, _p, _i, _o -> {:ok, %{session_id: "noop-stall"}} end,
                 max_turns: nil,
                 workspace_probe: unchanging_probe(),
                 max_consecutive_noop_turns: 2,
                 background_probe: fn _workspace, _host -> false end,
                 noop_backoff_ms: 0,
                 open_pr_fetcher: fn _ -> {:ok, nil} end
               )
    end
  end

  defp assert_keeps_waiting(ctx, extra) do
    use_memory_tracker!(self())
    issue = %{ctx.issue | state: "in-progress", labels: ["agent:in-progress"]}
    {:ok, turns} = Agent.start_link(fn -> 0 end)
    test_pid = self()

    opts =
      [
        run_turn: fn _s, _p, _i, _o ->
          send(test_pid, {:turn, Agent.get_and_update(turns, &{&1 + 1, &1 + 1})})
          {:ok, %{session_id: "noop-wait"}}
        end,
        max_turns: nil,
        workspace_probe: unchanging_probe(),
        max_consecutive_noop_turns: 2,
        noop_backoff_ms: 0,
        open_pr_fetcher: fn _ -> {:ok, nil} end
      ] ++ extra

    task = Task.async(fn -> run_loop(%{ctx | issue: issue}, opts) end)
    assert_receive {:turn, 5}, 10_000
    assert Task.yield(task, 0) == nil
    Task.shutdown(task, :brutal_kill)
    identifier = issue.identifier
    refute_received {:memory_tracker_state_update, ^identifier, "error"}
  end

  defp unchanging_probe, do: fn _workspace, _worker_host -> {:ok, "unchanged-workspace"} end

  defp use_memory_tracker!(recipient) do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(),
      tracker_kind: "memory",
      tracker_active_states: ["todo", "in-progress", "rework"]
    )

    Aiur.WorkflowStore.force_reload()
    Process.put(:memory_tracker_recipient, recipient)
  end

  defp run_loop(ctx, opts) do
    Application.put_env(:aiur, :memory_tracker_issues, [ctx.issue])
    {max_turns, opts} = Keyword.pop!(opts, :max_turns)
    # `resumed: true` keeps turn 1 on the inline resumed prompt instead of
    # rebuilding the full cold-start prompt, exactly as the sibling
    # `turn_loop_agent_support_test` does.
    opts = Keyword.put(opts, :resumed, true)
    # U4-T02: every no-op turn parks; queued wakes let the outer bound be reached.
    for _ <- 1..10, do: send(self(), {:resume_agent, 1})

    TurnLoop.run_turns(
      %{backend: "claude", workspace: ctx.workspace, worker_host: nil},
      ctx.workspace,
      ctx.issue,
      nil,
      opts,
      fn _ids -> {:ok, [ctx.issue]} end,
      ctx.orchestrator,
      nil,
      1,
      max_turns
    )
  end
end
