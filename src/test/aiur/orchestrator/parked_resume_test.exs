defmodule Aiur.Orchestrator.ParkedResumeTest do
  use Aiur.TestSupport

  alias Aiur.Orchestrator.State
  alias Aiur.Orchestrator.PauseResume.TrackerControl

  test "queued resume removes the park marker before its final tracker refresh" do
    issue = %Issue{
      id: "2954",
      identifier: "repo#2954",
      state: "todo",
      state_labels: ["todo"],
      labels: ["agent:todo", "agent:parked"],
      parked: true
    }

    state = %State{last_polled_issues: %{issue.id => issue}}
    issue_id = issue.id
    identifier = issue.identifier

    assert {:reply, {:tracker_io, {:resume, ^identifier, {:queued_fetched, ^issue}}, :fetch_issue_states_by_ids, [[^issue_id]]}, ^state} =
             TrackerControl.tracker_control_call(state, :resume, identifier)

    assert {:reply, {:tracker_io, {:resume, ^identifier, {:queued_unparked, ^issue}}, :remove_label, [^identifier, "agent:parked"]}, fetched_state} =
             TrackerControl.tracker_control_call(state, :resume, identifier, {:queued_fetched, issue}, {:ok, [issue]})

    assert {:reply, {:tracker_io, {:resume, ^identifier, {:queued_refreshed, cleared}}, :fetch_issue_states_by_ids, [[^issue_id]]}, cleared_state} =
             TrackerControl.tracker_control_call(
               fetched_state,
               :resume,
               identifier,
               {:queued_unparked, issue},
               :ok
             )

    refute cleared.parked
    refute "agent:parked" in cleared.labels
    assert cleared_state.last_polled_issues[issue_id] == cleared

    assert {:reply, {:error, {:park_marker_clear_failed, :tracker_unavailable}}, ^fetched_state} =
             TrackerControl.tracker_control_call(
               fetched_state,
               :resume,
               identifier,
               {:queued_unparked, issue},
               {:error, :tracker_unavailable}
             )
  end
end
