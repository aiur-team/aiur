defmodule Aiur.Orchestrator.DispatchWaitStatusTest do
  use Aiur.TestSupport

  import ExUnit.CaptureIO

  alias Aiur.Issue
  alias Aiur.Orchestrator.{DispatchOutcome, DispatchPolicy, State}
  alias Aiur.Orchestrator.StatusCLI.StatusTable
  alias Aiur.Orchestrator.StatusReport.AgentStatuses
  alias Aiur.Orchestrator.WaitingReason.Dispatch

  test "every policy decline has an owner and release in the lifecycle taxonomy" do
    kinds = ~w(dependency decision design_approval operator_hold spend_cap retry_backoff needs_person ci_red changes_requested pr_body conflict fleet bookkeeping)a

    for reason <- DispatchPolicy.dispatch_decline_reasons() do
      assert {:ok, {kind, owner, release}} = Dispatch.classify(reason), "missing dispatch hold mapping for #{reason}"
      assert kind in kinds
      assert byte_size(owner) > 0
      assert byte_size(release) > 0
    end

    assert {:ok, {:bookkeeping, "Dispatcher", _release}} = Dispatch.classify(:dispatch_pending)
    assert {:ok, {:dependency, "Running ticket", "The overlapping worker finishes or stops"}} = Dispatch.classify(:overlap_hot_path)
    assert {:ok, {:retry_backoff, "Dispatcher", "Refresh ticket and pull-request path evidence"}} = Dispatch.classify(:overlap_unavailable)
    assert :error = Dispatch.classify(:a_new_reason)
  end

  test "status prints the binding hold with its first observation and release" do
    issue = %Issue{id: "142", identifier: "142", state: "todo", title: "Paused todo", paused: true, dispatch_authorized?: true}
    state = %State{last_polled_issues: %{issue.id => issue}}
    recorded = DispatchOutcome.record(state, state, [issue], fn _ -> :ok end)
    assert {:paused, %DateTime{} = started} = recorded.dispatch_decline_since[issue.id]
    repeated = DispatchOutcome.record(recorded, recorded, [issue], fn _ -> :ok end)

    assert [status] = AgentStatuses.agent_statuses(repeated, fn _ -> {:unavailable, nil} end)

    assert %{kind: :operator_hold, owner: "Operator", since: ^started, release: "Remove the pause override", gate?: true} = status.dispatch_wait
    stamp = DateTime.to_iso8601(started)
    output = capture_io(fn -> StatusTable.print_status_table([status]) end)
    assert output =~ "#142"
    assert output =~ "operator_hold · Operator · since #{stamp} · release: Remove the pause override"
  end

  test "a full fleet replaces a cleared dependency with its current admission reason" do
    issue = %Issue{id: "1", identifier: "1", state: "todo", title: "Dependency cleared", dispatch_authorized?: true}
    state = %State{dispatch_declines: %{issue.id => :dependency}, effective_concurrent_agents: 1, max_concurrent_agents: 1}
    original = DispatchOutcome.record(state, state, [issue], fn _ -> :ok end)
    full = %{original | running: %{"2" => %{issue: %{issue | id: "2"}, work_state: :working}}}

    updated = DispatchOutcome.record(original, full, [issue], fn _ -> :ok end, :no_slots)
    assert {reason, %DateTime{}} = updated.dispatch_decline_since[issue.id]
    assert {:ok, {:fleet, "Dispatcher", _release}} = Dispatch.classify(reason)
  end

  test "mixed-case tracker states and tuple declines keep their public wait serializable" do
    row = %{issue_id: "142", tracker_state: "Todo", dispatch_decline_reason: {:authorization_deferred, {:upstream, :held}}}
    wait = Dispatch.for_row(row, %State{}, DateTime.utc_now())

    assert %{kind: :retry_backoff, reason: :authorization_deferred} = wait
    assert {:ok, encoded} = Jason.encode(wait)
    assert Jason.decode!(encoded)["reason"] == "authorization_deferred"
  end
end
