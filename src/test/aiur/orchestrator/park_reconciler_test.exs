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

    entry = %{
      pid: nil,
      ref: nil,
      identifier: issue.identifier,
      issue: %{issue | parked: true, labels: ["agent:parked"]},
      operator_parked: true,
      operator_parked_label_confirmed: true,
      control: %{status: :deactivated}
    }

    state = %State{running: %{issue.id => entry}, max_concurrent_agents: 10}

    result = Reconciler.maybe_reactivate_or_refresh(state, issue)

    assert get_in(result.running[issue.id], [:control, :status]) == :working
    assert is_pid(result.running[issue.id].pid)
    assert result.running[issue.id].issue == issue
    refute Map.has_key?(result.running[issue.id], :operator_parked)
  end

  test "keeps a just-parked reservation fenced through a stale unlabelled poll" do
    issue = %Issue{id: "issue-parked-race", identifier: "issue-parked-race", state: "in-progress"}
    parked_issue = %{issue | parked: true, labels: ["agent:parked"]}
    entry = %{pid: nil, ref: nil, identifier: issue.identifier, issue: parked_issue, operator_parked: true, control: %{status: :deactivated}}
    state = %State{running: %{issue.id => entry}, max_concurrent_agents: 10}

    stale_poll = Reconciler.maybe_reactivate_or_refresh(state, issue)
    assert stale_poll.running[issue.id].control.status == :deactivated
    assert stale_poll.running[issue.id].operator_parked
    refute Map.has_key?(stale_poll.running[issue.id], :operator_parked_label_confirmed)

    confirmed_poll = Reconciler.maybe_reactivate_or_refresh(stale_poll, parked_issue)
    assert confirmed_poll.running[issue.id].control.status == :deactivated
    assert confirmed_poll.running[issue.id].operator_parked_label_confirmed

    released_poll = Reconciler.maybe_reactivate_or_refresh(confirmed_poll, issue)
    assert released_poll.running[issue.id].control.status == :working
    refute Map.has_key?(released_poll.running[issue.id], :operator_parked)
    refute Map.has_key?(released_poll.running[issue.id], :operator_parked_label_confirmed)
  end
end
