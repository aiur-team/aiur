defmodule Aiur.Core.OrchestratorRetryResponsivenessTest do
  use Aiur.TestSupport

  alias Aiur.{Issue, Orchestrator}
  alias Aiur.Orchestrator.{Dispatcher, PauseResume, RetryEngine, TrackerTasks}

  setup do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(),
      tracker_kind: "memory",
      tracker_active_states: ["todo", "in-progress", "rework"]
    )

    server = start_supervised!({Orchestrator, initial_poll?: false})
    %{server: server}
  end

  test "a hung retry read lets dispatch complete and defers without spending a retry", %{server: server} do
    test_pid = self()
    issue = %Issue{id: "retry", identifier: "MT-RETRY", title: "Retry", state: "in-progress"}

    :sys.replace_state(server, fn state ->
      state = %{state | claimed: MapSet.new([issue.id]), last_polled_issues: %{issue.id => issue}, max_concurrent_agents: 3, effective_concurrent_agents: 3}

      {:noreply, next} =
        RetryEngine.handle_retry_issue(state, issue.id, 2, %{identifier: issue.identifier, retry_poll_failures: 2, terminal_membership_pending?: false},
          ensure_tracker_preflight_fun: fn current -> {:ok, current} end,
          fetch_issue_states_by_ids_fun: fn [id] ->
            send(test_pid, {:retry_read_started, id, self()})
            receive do: (:release -> {:ok, []})
          end
        )

      next
    end)

    receive_barrier({:retry_read_started, "retry", reader})
    ref = Process.monitor(reader)
    assert {:error, :dispatch_retry_scheduled} = PauseResume.resume_agent(server, issue.identifier)

    event = [:aiur, :orchestrator, :dispatch_cycle, :stop]
    handler = make_ref()
    :ok = :telemetry.attach(handler, event, &__MODULE__.notify_cycle/4, {server, test_pid})
    on_exit(fn -> :telemetry.detach(handler) end)
    send(server, :run_poll_cycle)

    assert_receive :dispatch_cycle_complete, 3_000
    assert Process.alive?(reader)

    assert_receive {:DOWN, ^ref, :process, ^reader, :killed}, 17_000
    state = :sys.get_state(server, 1_000)
    assert MapSet.member?(state.claimed, issue.id)
    assert %{attempt: 2, retry_poll_failures: 2, error: "retry poll timed out"} = state.retry_attempts[issue.id]
    refute TrackerTasks.running?(state, {:retry_poll, issue.id})
  end

  test "rework pin and resume answer while dispatch waits on ownership admission", %{server: server} do
    test_pid = self()
    candidate = %Issue{id: "candidate", identifier: "MT-CANDIDATE", title: "Candidate", state: "todo"}
    active = %Issue{id: "active", identifier: "MT-ACTIVE", title: "Active", state: "in-progress"}

    :sys.replace_state(server, fn state ->
      entry = %{pid: test_pid, ref: make_ref(), identifier: active.identifier, issue: active, control: %{status: :working}, started_at: DateTime.utc_now()}
      state = %{state | running: %{active.id => entry}, max_concurrent_agents: 3, effective_concurrent_agents: 3}

      Dispatcher.dispatch_issue(state, candidate, nil, nil,
        issue_fetcher: fn _ -> {:ok, [candidate]} end,
        blocked_by_hydrator: fn issue -> {:ok, issue} end,
        ownership_live_instances_fun: fn ->
          wait_in_admission(test_pid, :roster, {:error, :store_not_configured})
        end,
        lease_claim_fun: fn _ ->
          wait_in_admission(test_pid, :lease, :held)
        end,
        dispatch_result_fun: fn current ->
          send(test_pid, {:dispatch_finished, current.dispatch_declines[candidate.id]})
          current
        end
      )
    end)

    for stage <- [:roster, :lease] do
      assert_receive {:admission_started, ^stage, admission}, 1_000

      try do
        assert :ok = GenServer.call(server, {:pin_rework, active.identifier}, 1_000)
        resume = Task.async(fn -> PauseResume.resume_agent(server, active.identifier) end)
        assert {:ok, :already_running} = Task.await(resume, 1_000)
        assert :sys.get_state(server).running[active.id].issue.state == "rework"
      after
        send(admission, :release)
      end
    end

    assert_receive {:dispatch_finished, :shared_lease_held}, 1_000
  end

  defp wait_in_admission(test_pid, stage, result) do
    send(test_pid, {:admission_started, stage, self()})

    receive do
      :release -> result
    after
      4_000 -> exit(:test_admission_timeout)
    end
  end

  def notify_cycle(_event, _measurements, _metadata, {server, test_pid}) when server == self(),
    do: send(test_pid, :dispatch_cycle_complete)

  def notify_cycle(_event, _measurements, _metadata, _config), do: :ok
end
