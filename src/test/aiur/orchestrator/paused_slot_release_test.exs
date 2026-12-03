defmodule Aiur.Orchestrator.PausedSlotReleaseTest do
  use Aiur.TestSupport

  alias Aiur.Orchestrator.{MachineGrant, Slots, State}
  alias Aiur.Orchestrator.PauseResume.{QueuedResumes, Resume}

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

    resumed = QueuedResumes.drain(free)
    assert_received {:resume_agent, request_id}
    assert is_integer(request_id)
    assert resumed.running["paused"].control.status == :working
    assert Slots.available_slots(resumed) == 0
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
