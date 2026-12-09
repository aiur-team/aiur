defmodule Aiur.Orchestrator.ActiveDependencyDispatchTest do
  use Aiur.TestSupport

  alias Aiur.{Issue, Workflow}
  alias Aiur.Orchestrator.{Dispatcher, State, StatusReport}
  alias Aiur.Orchestrator.PauseResume.CompletedReplacement
  alias Aiur.Orchestrator.RetryEngine.{Lookup, Scheduling}

  @open_blocker %{id: "1270", identifier: "1270", state: "todo"}

  setup do
    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "memory",
      tracker_active_states: ["todo", "in-progress", "rework"]
    )

    issue = %Issue{id: "1329", identifier: "1329", title: "Dependent", state: "in-progress", labels: ["agent:in-progress"], state_labels: ["in-progress"]}
    state = %State{max_concurrent_agents: 4, effective_concurrent_agents: 4}
    {:ok, issue: issue, state: state}
  end

  test "a rework candidate refreshed as in-progress waits and the next poll starts it after closure", %{issue: issue, state: state} do
    rework = %{issue | state: "rework", labels: ["agent:rework"], state_labels: ["rework"]}
    Application.put_env(:aiur, :memory_tracker_issues, [issue])

    waiting =
      Dispatcher.dispatch_issue(state, rework, nil, nil,
        blocked_by_hydrator: fn
          %Issue{state: "rework"} = ticket -> {:ok, ticket}
          ticket -> {:ok, %{ticket | blocked_by: [@open_blocker]}}
        end,
        runner: fn _, _, _ -> flunk("an open blocker must hold the refreshed rework") end
      )

    assert_waiting(waiting, issue)
    assert_started_after_closure(waiting, issue)
  end

  test "a resume with cold blocker data waits and the next poll starts it after closure", %{issue: issue, state: state} do
    assert {{:error, :waiting_for_dependencies}, waiting} =
             Dispatcher.dispatch_prevalidated_issue(state, issue,
               blocked_by_hydrator: fn ticket -> {:ok, %{ticket | blocked_by: [@open_blocker]}} end,
               runner: fn _, _, _ -> flunk("an open blocker must hold resume") end
             )

    assert_waiting(waiting, issue)
    assert_started_after_closure(waiting, issue)
  end

  test "a retry waits without spending an attempt and resumes with the same rework head after closure", %{issue: issue, state: state} do
    Application.put_env(:aiur, :memory_tracker_issues, [%{issue | blocked_by: [@open_blocker]}])
    id = issue.id
    head = "head-before-rework"
    claimed = %{state | claimed: MapSet.new([id]), last_polled_issues: %{id => issue}}
    metadata = %{identifier: issue.identifier, rework_head_sha: head, outage_since_ms: -10_000, outage_alerted?: true, outage_attempt: 1, retry_poll_failures: 2}

    assert {:noreply, waiting} = Lookup.handle_retry_issue_lookup(issue, claimed, id, 2, metadata)
    assert waiting.dispatch_declines[id] == :dependency
    assert MapSet.member?(waiting.claimed, id)
    refute Map.has_key?(waiting.running, id)
    assert %{attempt: 2, delay_type: :dependency_wait, retry_label?: false, retry_token: token, timer_ref: timer} = waiting.retry_attempts[id]
    assert %{outage_since_ms: nil, outage_alerted?: false, outage_attempt: 0, retry_poll_failures: 0} = waiting.retry_attempts[id]
    assert [%{waiting_reason: :waiting_for_dependency}] = StatusReport.agent_statuses(waiting)

    Process.cancel_timer(timer)
    assert {:ok, 2, retained, retry} = Scheduling.pop_retry_attempt_state(waiting, id, token)

    paused = %{issue | blocked_by: [@open_blocker], paused: true}
    assert {:noreply, parked} = Lookup.handle_retry_issue_lookup(paused, retry, id, 2, retained)
    refute MapSet.member?(parked.claimed, id)
    refute Map.has_key?(parked.retry_attempts, id)

    released = %{issue | blocked_by: [%{@open_blocker | state: "closed"}]}
    Application.put_env(:aiur, :memory_tracker_issues, [released])
    parent = self()

    assert {:noreply, started} =
             Lookup.handle_retry_issue_lookup(released, retry, id, 2, retained,
               dispatch_fun: fn state, ticket, attempt, host, opts ->
                 runner = fn current, _, runner_opts -> send(parent, {:started, current.id, runner_opts[:rework_head_sha]}) end
                 Dispatcher.dispatch_issue(state, ticket, attempt, host, Keyword.put(opts, :runner, runner))
               end
             )

    assert_receive {:started, ^id, ^head}, 1_000
    assert Map.has_key?(started.running, id)
    refute Map.has_key?(started.retry_attempts, id)
  end

  test "replacing a completed worker shows the dependency wait when its resume is held", %{issue: issue, state: state} do
    entry = %{issue: issue, identifier: issue.identifier, pid: nil, ref: nil, control: %{status: :completed}, completed_provenance: true}
    state = %{state | running: %{issue.id => entry}, claimed: MapSet.new([issue.id])}

    assert {{:error, {:redispatch_deferred, :waiting_for_dependencies}}, waiting} =
             CompletedReplacement.replace_admitted_completed_entry_result(state, entry, issue, nil, fn state, ticket, attempt, host ->
               Dispatcher.do_dispatch_issue(state, ticket, attempt, host,
                 blocked_by_hydrator: fn current -> {:ok, %{current | blocked_by: [@open_blocker]}} end,
                 runner: fn _, _, _ -> flunk("an open blocker must hold completed replacement") end
               )
             end)

    assert [%{work_state: :completed, waiting_reason: :waiting_for_dependency}] = StatusReport.agent_statuses(waiting)
    assert %{running: [%{work_state: :completed, waiting_reason: :waiting_for_dependency}]} = StatusReport.snapshot_payload(waiting)
  end

  defp assert_waiting(state, issue) do
    assert state.dispatch_declines[issue.id] == :dependency
    refute MapSet.member?(state.claimed, issue.id)
    refute Map.has_key?(state.running, issue.id)
  end

  defp assert_started_after_closure(state, issue) do
    released = %{issue | blocked_by: [%{@open_blocker | state: "closed"}]}
    Application.put_env(:aiur, :memory_tracker_issues, [released])
    parent = self()

    started = Dispatcher.choose_issues(state, [released], runner: fn ticket, _, _ -> send(parent, {:started, ticket.id}) end)

    id = issue.id
    assert_receive {:started, ^id}, 1_000
    assert Map.has_key?(started.running, id)
    refute Map.has_key?(started.dispatch_declines, id)
  end
end
