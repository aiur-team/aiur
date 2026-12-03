defmodule Aiur.Orchestrator.TicketTransitionTableTest do
  use Aiur.TestSupport

  alias Aiur.{Issue, Tracker, Workflow}
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.Tracker.StateTransitions

  test "the transition table admits every declared edge and refuses an undeclared writer" do
    transitions = StateTransitions.transitions()
    refute Enum.empty?(transitions)

    for {from, to, writer} <- transitions do
      assert StateTransitions.allowed?(from, to, writer)
      refute StateTransitions.allowed?(from, to, :undeclared_writer)
    end
  end

  test "an illegal edge from the observed state is refused and alerts without changing the ticket" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "memory")

    previous_issues = Application.fetch_env(:aiur, :memory_tracker_issues)

    on_exit(fn ->
      case previous_issues do
        {:ok, issues} -> Application.put_env(:aiur, :memory_tracker_issues, issues)
        :error -> Application.delete_env(:aiur, :memory_tracker_issues)
      end
    end)

    issue = %Issue{id: "7", identifier: "7", state: "todo"}
    Application.put_env(:aiur, :memory_tracker_issues, [issue])
    emit = fn topic, details -> send(self(), {:refusal, topic, details}) end

    assert {:error, {:illegal_ticket_transition, {"todo", "rework", :head_verdict_router}}} =
             TicketTransition.write_state("7", "rework", writer: :head_verdict_router, emit_state_label_alert_fun: emit)

    assert_received {:refusal, "ticket.7.state_transition_refused", details}
    assert details[:needs_attention]
    assert details[:message] =~ "head_verdict_router"
    assert {:ok, [^issue]} = Tracker.fetch_issue_states_by_ids(["7"])
  end
end
