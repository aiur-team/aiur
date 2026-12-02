defmodule Aiur.Orchestrator.DispatchPolicy.DesignGateTest do
  use Aiur.TestSupport

  alias Aiur.Orchestrator.{DispatchPolicy, PauseResume, State}
  alias Aiur.Orchestrator.DispatchPolicy.DesignGate

  @state %State{max_concurrent_agents: 3, running: %{}, claimed: MapSet.new(), retry_attempts: %{}}
  @ui %Issue{id: "ui-1", identifier: "MT-UI", title: "Voice page", state: "Todo", labels: ["area:ui"], description: "Build it."}

  test "a UI ticket without an approved design export is held from implementation" do
    assert DispatchPolicy.dispatch_decision(@ui, @state) == {:skip, :design_required}
    assert DispatchPolicy.dispatch_decision(%{@ui | labels: ["role:ui", "design:approved"]}, @state) == {:skip, :design_required}

    linked = %{@ui | description: "Design: docs/design/voice/\n"}
    assert DispatchPolicy.dispatch_decision(linked, @state) == {:skip, :design_required}

    assert PauseResume.resume_decline_reason(:design_required, @ui, @state) == :ticket_design_required
  end

  test "an approved, linked design releases the ticket; non-UI and post-start tickets are untouched" do
    approved = %{@ui | labels: ["area:ui", "design:approved"], description: "Design: docs/design/voice/\n"}

    assert DispatchPolicy.should_dispatch_issue?(approved, @state)
    assert DispatchPolicy.should_dispatch_issue?(%{@ui | labels: ["area:backend"]}, @state)
    refute DispatchPolicy.dispatch_decision(%{@ui | state: "Rework"}, @state) == {:skip, :design_required}
  end

  test "the design gate finds a directive after a large body without calling the regex engine" do
    body = String.duplicate("Ordinary issue prose.\n", 12_000) <> "Design: \tdocs/design/voice/\r\n"
    approved = %{@ui | labels: ["area:ui", "design:approved"], description: body}
    session = :trace.session_create(:design_gate_regex, self(), [])

    try do
      assert 1 = :trace.function(session, {:re, :run, 3}, true, [])
      pid = self()
      task = Task.async(fn -> check_design_gate(pid, approved) end)
      assert 1 = :trace.process(session, task.pid, true, [:call, :arity])
      send(task.pid, :check_design_gate)
      assert_receive {:design_gate_result, false}, 1_000
      delivered = :trace.delivered(session, task.pid)
      assert_receive {:trace_delivered, _, ^delivered}, 1_000
      send(task.pid, :gate_observed)
      assert :gate_observed = Task.await(task)
      refute_received {:trace, _, :call, {:re, :run, 3}}
    after
      :trace.session_destroy(session)
    end
  end

  defp check_design_gate(parent, issue) do
    assert_receive :check_design_gate, 1_000
    send(parent, {:design_gate_result, DesignGate.held?(issue)})
    assert_receive :gate_observed, 2_000
  end
end
