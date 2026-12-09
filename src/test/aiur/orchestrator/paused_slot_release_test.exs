defmodule Aiur.Orchestrator.PausedSlotReleaseTest do
  use Aiur.TestSupport

  alias Aiur.Orchestrator.{MachineGrant, PauseResume, Reconciler, Slots, State}
  alias Aiur.Orchestrator.PauseResume.Resume
  alias Aiur.TestSupport.ControlRoutingFixture
  alias Aiur.Workflow

  test "a 30-minute pause frees the slot and keeps the worker paused" do
    now = DateTime.utc_now()
    entry = entry("paused", :paused)
    reserved = Map.put(entry, :paused_at, DateTime.add(now, -60, :second))
    released = Map.put(entry, :paused_at, DateTime.add(now, -30 * 60, :second))
    state = %State{max_concurrent_agents: 1, running: %{entry.issue.id => reserved}}

    assert Slots.available_slots(state) == 0
    assert MachineGrant.holder_ids(state) == [entry.issue.id]

    state = %{state | running: %{entry.issue.id => released}}
    assert Slots.available_slots(state) == 1
    assert MachineGrant.holder_ids(state) == []
    assert %{active: 0, paused: 1, reserved_paused: 0} = Slots.max_concurrent_agent_status(state)
  end

  test "a released worker resumes before new work after a slot opens" do
    paused = Map.put(entry("paused", :paused), :paused_at, DateTime.add(DateTime.utc_now(), -30 * 60, :second))
    active = entry("active", :working)
    newcomer = %Issue{id: "new", identifier: "new", state: "todo"}
    state = %State{max_concurrent_agents: 1, running: %{"paused" => paused, "active" => active}}

    assert {{:ok, :pending}, queued} = Resume.do_resume_running_issue(state, paused)
    assert queued.running["paused"].control.status == :paused
    refute_received {:resume_agent, _}

    free = %{queued | running: Map.delete(queued.running, "active")}
    assert Slots.available_slots(free) == 1
    assert Slots.dispatch_slots_decline(newcomer, free) == :fleet_capacity

    blocked = Reconciler.refresh_running_issue_states(free, [newcomer], fn ["paused"] -> {:error, :unavailable} end)
    refute_received {:resume_agent, _}
    assert blocked.running["paused"].control.status == :paused

    resumed = Reconciler.refresh_running_issue_states(blocked, [paused.issue])
    assert_received {:resume_agent, request_id}
    assert is_integer(request_id)
    assert resumed.running["paused"].control.status == :working
    assert Slots.available_slots(resumed) == 0
  end

  test "a correlated resume waits for the machine slot without sending the worker a control request" do
    alias Aiur.Gateway.Capacity
    alias Aiur.Project.Context

    start_supervised!({Capacity, projects: %{"o/a" => 1, "o/b" => 1}, ceiling: 1})
    :ok = Capacity.acquire("o/b", "already-running")

    paused = correlated_entry("paused", "in-progress", nil)
    state = %State{max_concurrent_agents: 1, running: %{"paused" => paused}}

    root = Aiur.TestSupport.tmp_root!("paused-slot-machine")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    project = %Aiur.Project{id: "o/a", repo: "o/a", config_path: Application.fetch_env!(:aiur, :workflow_file_path), state_root: root}

    Context.with_project(project, fn ->
      assert {:reply, {:error, {:control_rejected, rejection}}, already_paused} = PauseResume.request_control_call(state, "paused", :pause, 41)
      assert {:reply, {:ok, 42}, waiting} = PauseResume.request_control_call(already_paused, "paused", :resume, 42)
      assert {:reply, {:error, {:control_rejected, ^rejection}}, waiting} = PauseResume.request_control_call(waiting, "paused", :pause, 41)
      refute_received {:resume_agent, 42, 70}

      :ok = Capacity.sync("o/b", [])
      resumed = Reconciler.refresh_running_issue_states(waiting, [paused.issue])
      assert_received {:resume_agent, 42, 70}
      assert Slots.available_slots(resumed) == 0
      assert %{held: 1} = Capacity.snapshot()
    end)
  end

  test "a manual start counts a resume awaiting acknowledgement" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_active_states: ["todo", "in-progress", "rework"])
    first = correlated_entry("first", "in-progress", "worker-a")
    state = %State{max_concurrent_agents: 1, running: %{"first" => first}}

    assert Slots.manual_active_slot_available?(state)
    assert {:reply, {:ok, 42}, pending} = PauseResume.request_control_call(state, "first", :resume, 42)
    assert_received {:resume_agent, 42, 70}
    assert pending.running["first"].control.status == :paused
    refute Slots.manual_active_slot_available?(pending)
  end

  test "pending resume acknowledgements reserve worker-host capacity" do
    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_active_states: ["todo", "in-progress", "rework"],
      worker_max_concurrent_agents_per_host: 1
    )

    first = correlated_entry("first", "in-progress", "worker-a")
    same_state = correlated_entry("same-state", "in-progress", "worker-b")
    same_host = correlated_entry("same-host", "rework", "worker-a")
    active = entry("active", :working)
    entries = [first, same_state, same_host, active]
    state = %State{max_concurrent_agents: 1, running: Map.new(entries, &{&1.issue.id, &1})}

    assert {:reply, {:ok, 42}, queued} = PauseResume.request_control_call(state, "first", :resume, 42)
    assert {:reply, {:error, :control_request_conflict}, ^queued} = PauseResume.request_control_call(queued, "same-state", :resume, 42)
    assert {:reply, {:ok, 43}, queued} = PauseResume.request_control_call(queued, "same-state", :resume, 43)
    assert {:reply, {:ok, 44}, queued} = PauseResume.request_control_call(queued, "same-host", :resume, 44)
    refute_received {:resume_agent, _, 70}

    free = %{queued | max_concurrent_agents: 4, running: Map.delete(queued.running, "active")}
    resumed = Reconciler.refresh_running_issue_states(free, [first.issue, same_state.issue, same_host.issue])

    assert_received {:resume_agent, 42, 70}
    assert_received {:resume_agent, 43, 70}
    refute_received {:resume_agent, 44, 70}
    assert resumed.running["first"].control.status == :paused
    assert %{request_id: 44} = resumed.running["same-host"].slot_resume
  end

  defp correlated_entry(id, state, worker_host) do
    entry = entry(id, :paused)

    %{
      entry
      | control: %{status: :paused, can_interrupt: true, generation: 70, version: 1, application_confirmation: :confirmed},
        issue: %{entry.issue | state: state, tracker_identity: ControlRoutingFixture.tracker_identity(id)}
    }
    |> Map.put(:worker_host, worker_host)
    |> Map.put(:paused_at, DateTime.add(DateTime.utc_now(), -31 * 60, :second))
  end

  defp entry(id, status) do
    %{
      issue: %Issue{id: id, identifier: id, state: "in-progress"},
      identifier: id,
      pid: self(),
      control: %{status: status, can_interrupt: true}
    }
  end
end
