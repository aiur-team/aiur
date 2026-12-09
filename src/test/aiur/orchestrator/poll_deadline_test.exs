defmodule Aiur.Orchestrator.PollDeadlineTest do
  use Aiur.DispatcherTestSupport

  import ExUnit.CaptureLog

  alias Aiur.Orchestrator
  alias Aiur.Orchestrator.CiLifecycle.Poll
  alias Aiur.Orchestrator.DispatchCycleLiveness

  test "a hung candidate poll logs its stage stack and completes the cycle with an unavailable snapshot" do
    owner = self()
    state = start_cycle()
    pending = Dispatcher.start_candidate_poll(state, fn _cache -> await_release(owner) end)

    completed = expire_poll(pending, :dispatch_poll)

    assert completed.poll_cycles_completed == 1
    refute completed.candidate_snapshot_fresh?
    assert completed.snapshot_ready?
    assert [%{key: :human_wait_projection}] = Map.values(completed.tracker_tasks)
    assert is_reference(completed.tick_timer_ref)
  end

  test "a hung CI poll logs its stage stack and continues to a candidate poll" do
    owner = self()
    continuation = fn state -> Dispatcher.start_candidate_poll(state, fn _cache -> {:ok, [], %{}} end) end
    opts = [ci_issue_fetcher: fn _states -> await_release(owner) end, ci_recovery_enabled: false]

    pending = Poll.launch_ci_poll(%{start_cycle() | globally_paused: true}, opts, continuation, &TrackerTasks.start/4)
    resumed = expire_poll(pending, :ci_poll)

    assert is_integer(resumed.last_ci_poll_started_at_ms)
    assert TrackerTasks.running?(resumed, :dispatch_poll)
    refute TrackerTasks.running?(resumed, :ci_poll)

    [{ref, _job}] = Map.to_list(resumed.tracker_tasks)
    receive_barrier({^ref, {:ok, [], %{}}})
    assert {:noreply, completed} = Orchestrator.handle_info({ref, {:ok, [], %{}}}, resumed)
    assert completed.poll_cycles_completed == 1
    assert [%{key: :human_wait_projection}] = Map.values(completed.tracker_tasks)
  end

  defp start_cycle do
    DispatchCycleLiveness.start(%State{
      snapshot_key: self(),
      poll_interval_ms: 10,
      effective_poll_interval_ms: 10,
      poll_check_in_progress: true,
      candidate_snapshot_fresh?: true
    })
  end

  defp await_release(owner) do
    send(owner, {:fetch_started, self()})
    receive do: (:release -> {:ok, [], %{}})
  end

  defp expire_poll(state, stage) do
    [{ref, %{key: ^stage, task: task, timer: timer}}] = Map.to_list(state.tracker_tasks)
    worker = task.pid
    receive_barrier({:fetch_started, ^worker})
    on_exit(fn -> Process.exit(worker, :kill) end)
    assert is_reference(timer)
    assert is_integer(Process.read_timer(timer))
    monitor = Process.monitor(worker)

    log =
      capture_log(fn ->
        Process.cancel_timer(state.dispatch_cycle_watchdog_timer_ref)
        overdue = update_in(state.dispatch_cycle_started_monotonic_ms, &(&1 - 2 * state.effective_poll_interval_ms))
        assert {:noreply, stalled} = Orchestrator.handle_info({:dispatch_cycle_liveness_check, state.dispatch_cycle_watchdog_token}, overdue)
        assert stalled.dispatch_cycle_stage == inspect(stage)
        assert {:noreply, resumed} = Orchestrator.handle_info({:tracker_task_timeout, ref}, stalled)
        send(self(), {:resumed_poll, resumed})
      end)

    assert log =~ "dispatch cycle stalled stage=#{inspect(stage)}"
    assert log =~ "tracker task timed out stage=#{inspect(stage)}"
    assert log =~ "PollDeadlineTest.await_release/1"
    receive_barrier({:DOWN, ^monitor, :process, ^worker, :killed})
    assert_received {:resumed_poll, resumed}
    resumed
  end
end
