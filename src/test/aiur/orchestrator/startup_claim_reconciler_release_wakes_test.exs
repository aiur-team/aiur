defmodule Aiur.Orchestrator.StartupClaimReconcilerReleaseWakesTest do
  use ExUnit.Case, async: false

  alias Aiur.Issue
  alias Aiur.Orchestrator.{StartupClaimReconciler, State, TrackerTasks}

  test "a runner identified by stable issue ID keeps its claim after the display identifier changes" do
    issue = issue("5331", "in-progress")
    old_issue = %{issue | identifier: "old-repo#5331"}
    entry = %{identifier: old_issue.identifier, issue: old_issue, pid: self()}
    state = %State{running: %{issue.id => entry}, claimed: MapSet.new([issue.id])}

    {next, [^issue]} =
      reconcile(state, issue,
        ownership_fun: fn _ -> :none end,
        update_issue_state_fun: fn _, _, _ -> flunk("attempted to release the live runner's claim") end
      )

    assert next.orphaned_claim_since == %{}
    assert MapSet.member?(next.claimed, issue.id)
  end

  test "an in-flight retry lookup protects an in-progress claim without a runner" do
    assert_in_flight_claim_protected(:retry_poll)
  end

  test "in-flight ownership admission protects an in-progress claim without a runner" do
    assert_in_flight_claim_protected(:dispatch_ownership)
  end

  test "a rework claim waiting at fleet capacity is not observed or released across polls" do
    issue = issue("5330", "rework")

    state = %State{
      max_concurrent_agents: 1,
      effective_concurrent_agents: 1,
      running: %{"active" => %{issue: issue("active", "in-progress"), identifier: "active", control: %{status: :working}}}
    }

    state =
      Enum.reduce(1..4, state, fn _, current ->
        {next, [^issue]} =
          reconcile(current, issue, update_issue_state_fun: fn _, _, _ -> flunk("a rework ticket waiting for capacity is not an orphan") end)

        assert next.orphaned_claim_since == %{}
        next
      end)

    assert state.startup_claim_reconciliation_complete?
    refute_receive {:alert, "ticket.5330.agent.attention.orphan_claim_released", _opts}, 100
  end

  test "a successful release that leaves labels unchanged does not wake the Executor" do
    issue = issue("same-state", "in-progress")

    {state, [%Issue{state: "in-progress"}]} =
      reconcile(%State{}, issue,
        forced_target: "in-progress",
        update_issue_state_fun: fn "same-state", "in-progress", "in-progress" -> :ok end,
        emit_alert_fun: fn topic, _opts -> flunk("an unchanged state must not publish #{topic}") end
      )

    assert state.startup_claim_reconciliation_complete?
  end

  defp assert_in_flight_claim_protected(task_kind) do
    issue = issue("5332", "in-progress")
    state = %State{claimed: MapSet.new([issue.id])}
    state = TrackerTasks.start(state, {task_kind, issue.id}, fn -> receive do: (:finish -> :ok) end, fn current, _ -> current end)

    try do
      {next, candidates} =
        reconcile(state, issue,
          ownership_fun: fn _ -> :none end,
          update_issue_state_fun: fn _, _, _ -> flunk("attempted to release the in-flight claim") end
        )

      assert next.orphaned_claim_since == %{}
      assert next.claimed == MapSet.new([issue.id])
      assert candidates == [issue]
    after
      TrackerTasks.stop(state)
    end
  end

  defp reconcile(state, issue, opts) do
    defaults = [grace_ms: 0, open_pr_fetcher: fn _ -> {:ok, nil} end, create_comment_fun: fn _, _ -> :ok end, emit_alert_fun: fn _, _ -> :ok end]
    StartupClaimReconciler.reconcile(state, [issue], Keyword.merge(defaults, opts))
  end

  defp issue(identifier, state) do
    %Issue{id: "issue-#{identifier}", identifier: identifier, title: "Ticket #{identifier}", state: state}
  end
end
