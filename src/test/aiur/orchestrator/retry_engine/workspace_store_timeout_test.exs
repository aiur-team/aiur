defmodule Aiur.Orchestrator.RetryEngine.WorkspaceStoreTimeoutTest do
  use Aiur.TestSupport

  alias Aiur.AgentRunner
  alias Aiur.Orchestrator.{RetryEngine, State}
  alias Aiur.PollCadence
  alias Aiur.Workspace.Ownership.Store

  test "a receipt store timeout defers dispatch at the same attempt, including at the retry cap" do
    issue = %Issue{id: "store-timeout-test", identifier: "store-timeout-test", state: "in-progress"}
    timeout = {:workspace_ownership_unavailable, {:store_unavailable, {:timeout, {GenServer, :call, [Store, {:get, issue.identifier}, 5_000]}}}}

    reason = catch_exit(AgentRunner.handle_run_error(issue, timeout))

    for attempt <- [0, Config.max_retry_attempts()] do
      entry = %{ref: make_ref(), identifier: issue.identifier, issue: issue, retry_attempt: attempt, started_at: DateTime.utc_now()}
      state = %State{running: %{issue.id => entry}, claimed: MapSet.new([issue.id])}
      before_ms = System.monotonic_time(:millisecond)
      assert {:noreply, next} = RetryEngine.handle_agent_down(state, entry.ref, reason)

      assert next.running == %{}
      assert MapSet.member?(next.claimed, issue.id)
      assert %{attempt: ^attempt, delay_type: :workspace_ownership_store_timeout, transient_reason: ^reason, retry_label?: false} = retry = next.retry_attempts[issue.id]
      assert retry.due_at_ms >= before_ms + PollCadence.base_interval_ms(class: :dispatch)
      Process.cancel_timer(retry.timer_ref)
    end
  end
end
