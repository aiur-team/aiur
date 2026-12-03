defmodule Aiur.ControlCLI.ParkTest do
  use Aiur.TestSupport

  import ExUnit.CaptureIO

  alias Aiur.AgentControlCLI
  alias Aiur.Memory.Tracker, as: MemoryTracker
  alias Aiur.Orchestrator.Slots

  defmodule DelayedClearTracker do
    def fetch_issue_states_by_ids(ids) do
      send(Application.fetch_env!(:aiur, :memory_tracker_recipient), {:park_clear_read, self()})

      receive do
        :read_ticket -> MemoryTracker.fetch_issue_states_by_ids(ids)
      end
    end

    defdelegate update_issue_state(id, state, opts), to: MemoryTracker
    defdelegate remove_label(id, label), to: MemoryTracker
  end

  setup do
    :ok = write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "memory")
    Application.put_env(:aiur, :memory_tracker_issues, [])
    Application.put_env(:aiur, :memory_tracker_recipient, self())

    orchestrator = Process.whereis(Orchestrator)
    original = :sys.get_state(orchestrator)
    on_exit(fn -> if Process.alive?(orchestrator), do: :sys.replace_state(orchestrator, fn _ -> original end) end)

    issue = %Issue{id: "2952", identifier: "2952", state: "in-progress", paused: true}
    entry = %{issue: issue, identifier: issue.identifier, pid: nil, ref: nil, paused_reason: :operator, control: %{status: :paused}}
    :sys.replace_state(orchestrator, &%{&1 | running: %{issue.id => entry}, tracker_tasks: %{}})

    :ok
  end

  test "park reports pending, already parked, and refused targets with exit markers" do
    pending = capture_io(fn -> AgentControlCLI.park(["2952"]) end)
    assert pending =~ "parking #2952; tracker marker write pending"
    assert pending =~ "__AIUR_CONTROL_EXIT__:0"
    assert_receive {:memory_tracker_add_label, "2952", "agent:parked"}, 1_000

    assert await_orchestrator_state(Process.whereis(Orchestrator), fn state ->
             get_in(state.running, ["2952", :operator_parked]) == true
           end)

    already_parked = capture_io(fn -> AgentControlCLI.park(["2952"]) end)
    assert already_parked =~ "#2952 already parked"
    assert already_parked =~ "__AIUR_CONTROL_EXIT__:0"

    refused = capture_io(fn -> capture_io(:stderr, fn -> AgentControlCLI.park(["missing"]) end) end)
    assert refused =~ "__AIUR_CONTROL_ERROR__:✗ #missing could not be parked: no running agent"
    assert refused =~ "__AIUR_CONTROL_EXIT__:1"
  end

  # The RPC hop returns only stdout; a stderr-only reason reached the operator as
  # "returned no diagnostic output" (#4694).
  test "park accepts a paused ci-wait ticket that holds no reservation" do
    :sys.replace_state(Process.whereis(Orchestrator), fn state ->
      update_in(state.running["2952"].issue, &%{&1 | state: "ci-wait"})
    end)

    output = capture_io(fn -> AgentControlCLI.park(["2952"]) end)
    assert output =~ "parking #2952; tracker marker write pending"
    assert output =~ "__AIUR_CONTROL_EXIT__:0"
    assert_receive {:memory_tracker_add_label, "2952", "agent:parked"}, 1_000

    assert await_orchestrator_state(Process.whereis(Orchestrator), fn state ->
             get_in(state.running, ["2952", :operator_parked]) == true
           end)
  end

  test "park clear accepts at full capacity and leaves a todo ticket for dispatch" do
    orchestrator = Process.whereis(Orchestrator)
    ticket = %Issue{id: "2953", identifier: "2953", state: "in-progress", labels: ["agent:parked"], parked: true}
    Application.put_env(:aiur, :memory_tracker_issues, [ticket])

    adapters = Application.fetch_env!(:aiur, :tracker_adapters)
    Application.put_env(:aiur, :tracker_adapters, Map.put(adapters, "memory", DelayedClearTracker))
    on_exit(fn -> Application.put_env(:aiur, :tracker_adapters, adapters) end)

    state =
      :sys.replace_state(orchestrator, fn state ->
        state = put_in(state.running["2952"].control.status, :working)
        parked_entry = %{issue: ticket, identifier: ticket.identifier, pid: nil, ref: nil, control: %{status: :deactivated}}
        %{state | max_concurrent_agents: 1, session_max_concurrent_agents: nil, effective_concurrent_agents: 1, running: Map.put(state.running, ticket.id, parked_entry)}
      end)

    refute Slots.manual_active_slot_available?(state)
    output = capture_io(fn -> AgentControlCLI.clear_park([ticket.id]) end)
    assert output =~ "park clear accepted for #2953; tracker update pending"
    assert output =~ "__AIUR_CONTROL_EXIT__:0"

    receive_barrier({:park_clear_read, reader})
    assert {:ok, [^ticket]} = MemoryTracker.fetch_issue_states_by_ids([ticket.id])
    send(reader, :read_ticket)

    settled = await_orchestrator_state(orchestrator, &(&1.tracker_tasks == %{}))
    assert {:ok, [%Issue{state: "todo", parked: false, labels: []}]} = MemoryTracker.fetch_issue_states_by_ids([ticket.id])
    assert settled.running == Map.delete(state.running, ticket.id)
    assert settled.claimed == state.claimed
  end

  test "repeating park clear never moves the unparked ticket back to todo" do
    orchestrator = Process.whereis(Orchestrator)
    ticket = %Issue{id: "2953", identifier: "2953", state: "todo", labels: ["agent:parked"], parked: true}
    Application.put_env(:aiur, :memory_tracker_issues, [ticket])

    assert capture_io(fn -> AgentControlCLI.clear_park([ticket.id]) end) =~ "__AIUR_CONTROL_EXIT__:0"
    assert await_orchestrator_state(orchestrator, &(&1.tracker_tasks == %{}))
    assert_received {:memory_tracker_remove_label, "2953", "agent:parked"}

    advanced = %{ticket | state: "in-progress", labels: ["agent:in-progress"], parked: false}
    Application.put_env(:aiur, :memory_tracker_issues, [advanced])

    assert capture_io(fn -> AgentControlCLI.clear_park([ticket.id]) end) =~ "__AIUR_CONTROL_EXIT__:0"
    assert await_orchestrator_state(orchestrator, &(&1.tracker_tasks == %{}))
    assert {:ok, [^advanced]} = MemoryTracker.fetch_issue_states_by_ids([ticket.id])
    refute_received {:memory_tracker_state_update, "2953", _}
    refute_received {:memory_tracker_remove_label, "2953", _}
  end

  test "park clear retry releases a local fence after the tracker already accepted the clear" do
    orchestrator = Process.whereis(Orchestrator)
    ticket = %Issue{id: "2952", identifier: "2952", state: "todo"}
    Application.put_env(:aiur, :memory_tracker_issues, [ticket])

    :sys.replace_state(orchestrator, fn state ->
      update_in(state.running[ticket.id], fn entry ->
        %{entry | control: %{status: :deactivated}, issue: %{entry.issue | parked: true}}
        |> Map.put(:operator_parked, true)
      end)
    end)

    assert capture_io(fn -> AgentControlCLI.clear_park([ticket.id]) end) =~ "__AIUR_CONTROL_EXIT__:0"
    settled = await_orchestrator_state(orchestrator, &(&1.tracker_tasks == %{}))
    refute Map.has_key?(settled.running, ticket.id)
    assert {:ok, [^ticket]} = MemoryTracker.fetch_issue_states_by_ids([ticket.id])
    refute_received {:memory_tracker_state_update, "2952", _}
    refute_received {:memory_tracker_remove_label, "2952", _}
  end

  test "park clear leaves a parked pull request alone" do
    orchestrator = Process.whereis(Orchestrator)
    pr = %Issue{id: "2953", identifier: "2953", state: "in-progress", parked: true, labels: ["agent:parked"], url: "https://github.com/owner/repo/pull/2953"}
    Application.put_env(:aiur, :memory_tracker_issues, [pr])

    assert capture_io(fn -> AgentControlCLI.clear_park([pr.id]) end) =~ "__AIUR_CONTROL_EXIT__:0"
    assert await_orchestrator_state(orchestrator, &(&1.tracker_tasks == %{}))
    assert {:ok, [^pr]} = MemoryTracker.fetch_issue_states_by_ids([pr.id])
    refute_received {:memory_tracker_state_update, "2953", _}
    refute_received {:memory_tracker_remove_label, "2953", _}
  end
end
