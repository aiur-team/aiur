Code.require_file("../../../support/tracker_io_poll_barrier.exs", __DIR__)

defmodule Aiur.Orchestrator.Status.SnapshotDispatchIsolationTest do
  use Aiur.TestSupport

  import Aiur.OrchestratorStatusSupport, only: [eventually?: 1, restore_application_env: 2, wait_for_published_snapshot: 3]
  import Aiur.TrackerIoPollBarrier, only: [await_poll_finished: 2]

  alias Aiur.Orchestrator.{SnapshotCache, SnapshotStore, State}
  alias Aiur.Orchestrator.StatusReport.{AgentStatuses, HumanWait}
  alias Aiur.TicketActivity

  test "a blocked cold fleet read leaves the dispatcher free to complete a poll cycle" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "memory")
    previous = Application.get_env(:aiur, :snapshot_projection_timeout_ms)
    Application.put_env(:aiur, :snapshot_projection_timeout_ms, 30_000)
    on_exit(fn -> restore_application_env(:snapshot_projection_timeout_ms, previous) end)
    orchestrator = start_supervised!({Orchestrator, initial_poll?: false})
    assert :snapshot_unpublished = Orchestrator.dashboard_snapshot(orchestrator, 1_000)
    await_orchestrator_state(orchestrator, &(&1.tracker_tasks == %{}))

    {query, before_release} =
      with_blocked_fleet_read(orchestrator, :infinity, fn query ->
        assert %{queued: true} = Orchestrator.request_refresh(orchestrator)
        assert %State{poll_cycles_completed: 1} = await_poll_finished(orchestrator, 15_000)
        assert Task.yield(query, 0) == nil
        {query, DateTime.utc_now()}
      end)

    assert {:ok, %{running: [], idle: []}, %{status: :current, observed_at: observed_at}} = Task.await(query)
    assert {:ok, observation, 0} = DateTime.from_iso8601(observed_at)
    assert DateTime.compare(observation, before_release) == :lt
  end

  test "an expired live projection replies before the caller's deadline" do
    orchestrator = start_supervised!({Orchestrator, initial_poll?: false})

    with_blocked_fleet_read(orchestrator, :infinity, fn query ->
      assert {:error, :timeout} = Task.await(query, 7_000)
    end)
  end

  defp with_blocked_fleet_read(orchestrator, timeout, assert_while_blocked) do
    activity = Process.whereis(TicketActivity)
    supervisor = Process.whereis(Aiur.TaskSupervisor)
    :ok = :sys.suspend(activity)
    :erlang.trace(orchestrator, true, [:send])
    :erlang.trace(supervisor, true, [:send, :set_on_spawn])
    query = Task.async(fn -> Orchestrator.fleet_view(orchestrator, timeout) end)

    try do
      assert_receive {:trace, reader, :send, {:"$gen_call", _, {:snapshots, _}}, ^activity}, 2_000

      refute reader == orchestrator
      true = :erlang.suspend_process(reader)

      try do
        assert_while_blocked.(query)
      after
        if Process.alive?(reader), do: :erlang.resume_process(reader)
      end
    after
      :erlang.trace(orchestrator, false, [:send])
      :erlang.trace(supervisor, false, [:send, :set_on_spawn])
      :ok = :sys.resume(activity)
    end
  end

  test "the poll projects human-wait rows outside the dispatch mailbox" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "memory")
    orchestrator = start_supervised!({Orchestrator, initial_poll?: false})
    Code.ensure_loaded!(AgentStatuses)
    pattern = {AgentStatuses, :agent_statuses, 1}
    :erlang.trace_pattern(pattern, true, [:global])
    :erlang.trace(orchestrator, true, [:call])
    :erlang.trace(Process.whereis(Aiur.TaskSupervisor), true, [:call, :set_on_spawn])

    try do
      assert %{queued: true} = Orchestrator.request_refresh(orchestrator)
      assert_receive {:trace, reader, :call, {AgentStatuses, :agent_statuses, [%State{}]}}, 2_000
      refute reader == orchestrator
      assert %State{poll_cycles_completed: 1} = await_poll_finished(orchestrator, 15_000)
    after
      :erlang.trace(Process.whereis(Aiur.TaskSupervisor), false, [:call, :set_on_spawn])
      :erlang.trace_pattern(pattern, false, [:global])
    end
  end

  test "a human-wait scan superseded by a poll projects the newer state" do
    orchestrator = start_supervised!({Orchestrator, initial_poll?: false})
    Code.ensure_loaded!(AgentStatuses)
    pattern = {AgentStatuses, :agent_statuses, 1}
    supervisor = Process.whereis(Aiur.TaskSupervisor)
    :erlang.trace_pattern(pattern, true, [:global])
    :erlang.trace(supervisor, true, [:call, :set_on_spawn])

    try do
      :sys.replace_state(orchestrator, fn state ->
        # Hold result handling until the poll counter advances.
        next = HumanWait.schedule(state, DateTime.utc_now())
        %{next | poll_cycles_completed: 1}
      end)

      assert_receive {:trace, _, :call, {AgentStatuses, :agent_statuses, [%State{snapshot_key: ^orchestrator, poll_cycles_completed: 0}]}}, 2_000
      assert_receive {:trace, _, :call, {AgentStatuses, :agent_statuses, [%State{snapshot_key: ^orchestrator, poll_cycles_completed: 1}]}}, 2_000
    after
      :erlang.trace(supervisor, false, [:call, :set_on_spawn])
      :erlang.trace_pattern(pattern, false, [:global])
    end
  end

  test "a human-wait scan superseded by a resume projects the working agent" do
    orchestrator = start_supervised!({Orchestrator, initial_poll?: false})
    issue = %Issue{id: "resumed-8656", identifier: "resumed-8656", state: "in-progress"}
    entry = %{identifier: issue.identifier, issue: issue, paused_reason: :input_required, control: %{status: :paused}}
    working = %{entry | paused_reason: nil, control: %{status: :working}}
    Code.ensure_loaded!(AgentStatuses)
    pattern = {AgentStatuses, :agent_statuses, 1}
    supervisor = Process.whereis(Aiur.TaskSupervisor)
    :erlang.trace_pattern(pattern, true, [:global])
    :erlang.trace(supervisor, true, [:call, :set_on_spawn])

    try do
      :sys.replace_state(orchestrator, fn state ->
        pending = HumanWait.schedule(%{state | running: %{issue.id => entry}}, DateTime.utc_now())
        %{pending | running: %{issue.id => working}}
      end)

      assert_receive {:trace, _, :call, {AgentStatuses, :agent_statuses, [%State{snapshot_key: ^orchestrator, running: %{"resumed-8656" => ^entry}}]}}, 2_000
      assert_receive {:trace, _, :call, {AgentStatuses, :agent_statuses, [%State{snapshot_key: ^orchestrator, running: %{"resumed-8656" => ^working}}]}}, 2_000
    after
      :erlang.trace(supervisor, false, [:call, :set_on_spawn])
      :erlang.trace_pattern(pattern, false, [:global])
      :sys.replace_state(orchestrator, &%{&1 | running: %{}})
    end
  end

  test "an expired projection retains the aged snapshot and releases the next projection" do
    key = self()
    on_exit(fn -> SnapshotStore.discard(key) end)
    generation = SnapshotStore.begin_generation(key)
    :ok = SnapshotStore.publish(key, %{running: [], marker: :last_good})
    original = SnapshotCache.get(key)
    store = Process.whereis(SnapshotStore)
    activity = Process.whereis(TicketActivity)
    :ok = :sys.suspend(activity)
    :erlang.trace(store, true, [:send, :set_on_spawn])

    try do
      :ok = SnapshotStore.publish_state(key, generation, %State{orphaned_agent_reap_count: 1})

      assert_receive {:trace, worker, :send, {:"$gen_call", _, {:snapshots, _}}, ^activity}, 2_000

      ref = Process.monitor(worker)
      true = :erlang.suspend_process(worker)

      assert_receive {:DOWN, ^ref, :process, ^worker, :snapshot_timeout}, 7_000
      assert eventually?(fn -> is_nil(:sys.get_state(store).task_ref) end)
      send(self(), :visible_mailbox_backlog)
      assert {:stale, %{marker: :last_good}, %{age_ms: age}} = SnapshotStore.read(key, 0)
      assert age > 0
      assert SnapshotCache.get(key) == original
      :ok = SnapshotStore.publish_state(key, generation, %State{orphaned_agent_reap_count: 2})
    after
      :erlang.trace(store, false, [:all])
      :ok = :sys.resume(activity)
    end

    assert {:current, %{orphaned_agent_reap_count: 2}, _} =
             wait_for_published_snapshot(key, &(&1[:orphaned_agent_reap_count] == 2), 3_000)
  end
end
