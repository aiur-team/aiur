defmodule Aiur.Orchestrator.ResumeControlRegressionTest do
  # Shared application Orchestrator fixture for idle-decision and crash regressions.
  use Aiur.TestSupport
  import ExUnit.CaptureIO
  alias Aiur.{AgentControlCLI, DecisionStore, Issue}
  alias Aiur.Events.Exchange
  alias Aiur.Orchestrator.{ControlLifecycle, PauseResume, StatusReport, StatusReport.RunningSummaries}
  alias Aiur.TrackerIdentity
  import Aiur.SnapshotFenceSupport, only: [fence_snapshot_read_model: 0]
  import Aiur.TrackerTaskDrainSupport, only: [drain_tracker_tasks: 3, drain_tracker_tasks: 4]
  @probe_timeout_ms 15_000

  setup %{test: test_name} do
    pid = Process.whereis(Orchestrator)
    original_state = :sys.get_state(pid, @probe_timeout_ms)

    # Control queries read the SnapshotStore read model first, keyed by the
    # shared registered name, so a projection an earlier module published would
    # hide the running entries these cases inject. A new generation fences
    # in-flight projections, and the Orchestrator adopts it (as in #2719).
    snapshot_generation = fence_snapshot_read_model()

    # Poll reads run in tracker tasks. A poll an earlier case started can still
    # be held by that case's slow tracker double; its late result would apply in
    # the owner during this case and stall the control budget. Freeze
    # polling and cancel in-flight tracker work before each case.
    :sys.replace_state(pid, fn state ->
      if is_reference(state.tick_timer_ref), do: Process.cancel_timer(state.tick_timer_ref)
      %{state | poll_frozen: true, tick_timer_ref: nil, tick_token: make_ref(), next_poll_due_at_ms: nil}
    end)

    drain_tracker_tasks(pid, 15_000, to_string(test_name), original_state.tracker_tasks)

    :sys.replace_state(pid, fn state ->
      if is_reference(state.tick_timer_ref), do: Process.cancel_timer(state.tick_timer_ref)

      %{
        state
        | snapshot_generation: snapshot_generation,
          running: %{},
          last_polled_issues: %{},
          retry_attempts: %{},
          claimed: MapSet.new(),
          blocked_ticket_ids: nil,
          control_lifecycle: %ControlLifecycle{},
          tick_timer_ref: nil,
          tick_token: make_ref(),
          next_poll_due_at_ms: nil,
          poll_check_in_progress: false,
          poll_frozen: true,
          candidate_snapshot_fresh?: true,
          snapshot_ready?: false,
          globally_paused: false,
          dispatch_recovery: %{state.dispatch_recovery | workspace_ownership: %{waits: %{}, ready: %{}}}
      }
    end)

    on_exit(fn ->
      if Process.alive?(pid) do
        snapshot_generation = fence_snapshot_read_model()
        drain_tracker_tasks(pid, 15_000, to_string(test_name))
        :sys.replace_state(pid, fn _state -> %{original_state | snapshot_generation: snapshot_generation, tracker_tasks: %{}} end)
      end
    end)

    {:ok, orchestrator: pid}
  end

  defp use_memory_tracker!(issues) do
    workflow = Workflow.workflow_file_path()

    write_workflow_file!(workflow,
      tracker_kind: "memory",
      max_concurrent_agents: 4,
      agent_kind: "fake",
      workspace_root: Path.expand("../workspaces", Path.dirname(workflow))
    )

    previous = Application.get_env(:aiur, :memory_tracker_issues)
    Application.put_env(:aiur, :memory_tracker_issues, issues)

    on_exit(fn ->
      if is_nil(previous),
        do: Application.delete_env(:aiur, :memory_tracker_issues),
        else: Application.put_env(:aiur, :memory_tracker_issues, previous)
    end)
  end

  defp idle_issue(id) do
    %Issue{id: id, identifier: id, title: "Issue #{id}", state: "In Progress", labels: ["agent:in-progress"]}
  end

  defp blocking_command!(identifier) do
    assert {:ok, %{decision: decision}} =
             DecisionStore.request(%{"question" => "Should this ticket wait?", "blocking" => true}, ticket: %{identifier: identifier})

    on_exit(fn -> DecisionStore.expire(decision.decision_id, "agent_not_running") end)
    decision
  end

  defp working_entry(issue_id, identifier, pid) do
    %{
      pid: pid,
      ref: make_ref(),
      identifier: identifier,
      issue: %Issue{
        id: issue_id,
        identifier: identifier,
        state: "In Progress",
        title: "Issue #{identifier}",
        tracker_identity: %TrackerIdentity{
          version: 1,
          status: :joinable,
          kind: :github,
          owner: "owner",
          repository: "repo",
          provider_id: "I_kwDO#{issue_id}",
          identifier: identifier,
          reason: nil
        }
      },
      control: %{
        can_interrupt: true,
        safe_checkpoints: [:notification],
        status: :working,
        generation: 1,
        version: 1,
        application_confirmation: :confirmed
      },
      session_id: "thread-#{identifier}",
      agent_input_tokens: 0,
      agent_output_tokens: 0,
      agent_total_tokens: 0,
      started_at: DateTime.utc_now()
    }
  end

  describe "resume of an idle ticket held by an open blocking decision" do
    test "starts the idle ticket after the blocking Command is mooted before the next poll", %{orchestrator: pid} do
      use_memory_tracker!([idle_issue("52")])
      bystander = spawn_link(fn -> Process.sleep(:infinity) end)
      decision = blocking_command!("52")
      decision_id = decision.decision_id
      assert {:ok, blocked_ticket_ids} = DecisionStore.blocked_ticket_ids()

      :sys.replace_state(pid, fn state ->
        %{
          state
          | running: %{"53" => working_entry("53", "53", bystander)},
            last_polled_issues: %{"52" => idle_issue("52")},
            blocked_ticket_ids: blocked_ticket_ids
        }
      end)

      assert {:error, {:blocked_on_decision, %{decision_ids: [^decision_id], store: :available}}} =
               PauseResume.resume_agent(pid, "52")

      assert Process.whereis(Orchestrator) == pid
      assert %{"53" => %{pid: ^bystander}} = :sys.get_state(pid).running

      assert {:ok, %{decision: %{decision_status: :moot}}} =
               DecisionStore.moot(decision_id, %{"reason_class" => "origin_agent_gone", "expected_version" => decision.version}, actor: %{kind: :operator, id: "resume-test"})

      assert MapSet.member?(:sys.get_state(pid).blocked_ticket_ids, "52")
      assert {:ok, :started} = PauseResume.resume_agent(pid, "52")
    end

    test "the CLI prints a readable refusal that names the decision hold", %{orchestrator: pid} do
      use_memory_tracker!([idle_issue("54")])
      decision = blocking_command!("54")

      :sys.replace_state(pid, fn state ->
        %{state | last_polled_issues: %{"54" => idle_issue("54")}, blocked_ticket_ids: MapSet.new(["54"])}
      end)

      stderr =
        capture_io(:stderr, fn ->
          output = capture_io(fn -> AgentControlCLI.resume(["54"]) end)
          assert output =~ "__AIUR_CONTROL_EXIT__:1"
        end)

      assert stderr =~ "failed to resume #54"
      assert stderr =~ "open blocking decision"
      assert stderr =~ decision.decision_id
      refute stderr =~ "function_clause"
      assert Process.whereis(Orchestrator) == pid
    end
  end

  describe "a crash inside a control call" do
    test "replies with an error and keeps the orchestrator and its registry", %{orchestrator: pid} do
      bystander = spawn_link(fn -> Process.sleep(:infinity) end)
      corrupt = "44" |> working_entry("44", self()) |> Map.put(:control, "corrupt")

      :sys.replace_state(pid, fn state ->
        %{state | running: %{"44" => corrupt, "53" => working_entry("53", "53", bystander)}}
      end)

      assert %{"44" => :unknown, "53" => :working} =
               RunningSummaries.running_summaries(:sys.get_state(pid))
               |> Map.new(&{&1.identifier, &1.work_state})

      # The status projection reads the same corrupt entry. Before #7537 it
      # raised here and crashed the orchestrator call instead of answering, so
      # which error the pause call below saw depended on this read's timing.
      assert %{running: rows} = StatusReport.snapshot_api(pid, @probe_timeout_ms)
      assert %{control: %{unit_control: :request_only}} = Enum.find(rows, &(&1.identifier == "44"))

      :ok = Exchange.subscribe("ticket.44.agent.attention.control-call-crashed")

      log =
        capture_log(fn ->
          assert {:error, {:control_call_crashed, :resume, summary}} =
                   PauseResume.resume_agent(pid, "44")

          assert summary =~ "no function clause matching"
          assert {:error, {:control_call_crashed, :pause, _}} = PauseResume.pause_agent(pid, "44")
        end)

      assert log =~ "kept its agent registry"
      assert_receive {:event, %{topic: "ticket.44.agent.attention.control-call-crashed"}}, 2_000
      assert Process.whereis(Orchestrator) == pid
      assert %{"53" => %{pid: ^bystander}, "44" => _} = :sys.get_state(pid).running
    end
  end
end
