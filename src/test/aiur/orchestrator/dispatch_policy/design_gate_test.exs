defmodule Aiur.Orchestrator.DispatchPolicy.DesignGateTest do
  use Aiur.TestSupport

  alias Aiur.Orchestrator.{DispatchPolicy, PauseResume, State}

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
end
