defmodule Aiur.Orchestrator.ParkReconcilerTest do
  use Aiur.TestSupport

  alias Aiur.Orchestrator.{Reconciler, State}

  setup do
    test_pid = self()
    on_exit(fn -> Aiur.TestSupport.stop_test_runners(test_pid) end)
    :ok
  end

  test "reactivates a released parked reservation when the tracker marker is gone" do
    issue = %Issue{id: "issue-parked", identifier: "issue-parked", state: "in-progress"}
    entry = %{pid: nil, ref: nil, identifier: issue.identifier, issue: issue, operator_parked: true, control: %{status: :deactivated}}
    state = %State{running: %{issue.id => entry}, max_concurrent_agents: 10}

    result = Reconciler.maybe_reactivate_or_refresh(state, issue)

    assert get_in(result.running[issue.id], [:control, :status]) == :working
    assert is_pid(result.running[issue.id].pid)
    assert result.running[issue.id].issue == issue
    refute Map.has_key?(result.running[issue.id], :operator_parked)
  end
end
