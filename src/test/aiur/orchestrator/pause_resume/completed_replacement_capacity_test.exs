defmodule Aiur.Orchestrator.PauseResume.CompletedReplacementCapacityTest do
  use Aiur.TestSupport

  import Aiur.OrchestratorStatusSupport

  alias Aiur.ControlCLI.Reasons
  alias Aiur.Orchestrator.{OverrideRecovery, PauseResume}

  setup do
    test_pid = self()
    on_exit(fn -> Aiur.TestSupport.stop_test_runners(test_pid) end)
    :ok
  end

  # A per-state cap is still a capacity wait: override recovery, `aiur rework`
  # and queue_when_full key off OverrideRecovery.capacity?/1 (#8363 review).
  test "a state-cap decline on completed replacement stays a recognized capacity wait" do
    issue = completed_rework_issue("replacement-state-cap")
    configure_completed_revalidation!([issue], max_concurrent_agents: 3, max_concurrent_agents_by_state: %{"rework" => 1})
    {state, parked_entry, _worker, _item_ids} = tracker_completed_retention_fixture(issue)

    other =
      "other-replacement-state-cap"
      |> running_entry("MT-OTHER-REPLACEMENT-STATE-CAP", :working)
      |> Map.put(:issue, completed_rework_issue("other-replacement-state-cap"))

    state = %{state | running: Map.put(state.running, "other-replacement-state-cap", other)}

    assert {{:error, reason}, _state} = PauseResume.dispatch_completed_replacement_result(state, parked_entry, issue)
    assert reason == {:redispatch_deferred, {:state_concurrency_limit_reached, "rework"}}
    assert OverrideRecovery.capacity?(reason)
    assert Reasons.format_reason(reason) =~ "ticket state rework is at its concurrency limit"
  end
end
