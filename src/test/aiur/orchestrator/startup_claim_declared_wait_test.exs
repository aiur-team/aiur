defmodule Aiur.Orchestrator.StartupClaimDeclaredWaitTest do
  use ExUnit.Case, async: false

  alias Aiur.{Commands, Issue, TrackerIdentity}
  alias Aiur.Orchestrator.{DispatchPolicy, StartupClaimReconciler, State, WaitingReason}
  alias Aiur.Orchestrator.IssueSync.StrandedTickets
  alias Aiur.Orchestrator.StatusCLI.StatusTable

  @issue %Issue{id: "2076", identifier: "2076", title: "Waiting worker", state: "in-progress", lifecycle_status: "in_progress"}
  @blocker %{id: "2100", identifier: "2100", state: "todo"}

  test "restart retains and defers a claim while a blocking Command is open" do
    held = %State{blocked_ticket_ids: MapSet.new([Commands.decision_ticket_key(@issue)])}
    opts = reconcile_opts()

    {state, [deferred]} = StartupClaimReconciler.reconcile(held, [@issue], opts)
    assert deferred.state == "in-progress"
    assert deferred.lifecycle_status == "deferred"
    assert deferred.lifecycle_category == "frozen"
    assert {:skip, :blocked_on_decision} = DispatchPolicy.dispatch_candidate_decision(deferred, state)

    row = %{
      issue_id: deferred.id,
      identifier: deferred.identifier,
      title: deferred.title,
      labels: ["agent:in-progress"],
      state: :idle,
      tracker_state: deferred.state,
      waiting_reason: :waiting_for_human
    }

    status = WaitingReason.attach(row, %{state | last_polled_issues: %{deferred.id => deferred}})
    assert %{lifecycle_status: "deferred", dispatch_wait: %{reason: :blocked_on_decision}} = status
    assert ExUnit.CaptureIO.capture_io(fn -> StatusTable.print_status_table([status]) end) =~ "status=deferred"

    refute_received {:release, _, _, _}

    cleared = %{state | blocked_ticket_ids: MapSet.new()}
    assert {_, [%Issue{state: "todo"}]} = StartupClaimReconciler.reconcile(cleared, [@issue], opts)
    assert_received {:release, "2076", "todo", "in-progress"}
  end

  test "restart retains and defers a claim while a native prerequisite is open" do
    opts = Keyword.put(reconcile_opts(), :cached_blocked_by_fun, fn issue -> {:ok, %{issue | blocked_by: [@blocker]}} end)

    {state, [deferred]} = StartupClaimReconciler.reconcile(%State{}, [@issue], opts)
    assert deferred.state == "in-progress"
    assert deferred.lifecycle_status == "deferred"
    assert {:skip, :dependency} = DispatchPolicy.dispatch_candidate_decision(deferred, state)

    assert :waiting_for_dependency =
             WaitingReason.for_running(%{tracker_state: deferred.state, work_state: :paused, pause_reason: :blocker_dependency})

    refute_received {:release, _, _, _}

    cleared = Keyword.put(opts, :cached_blocked_by_fun, fn issue -> {:ok, %{issue | blocked_by: [%{@blocker | state: "done"}]}} end)
    assert {_, [%Issue{state: "todo"}]} = StartupClaimReconciler.reconcile(state, [@issue], cleared)
    assert_received {:release, "2076", "todo", "in-progress"}
  end

  test "a cold GitHub cache rechecks the prerequisite before releasing an orphan" do
    identity = %TrackerIdentity{kind: :github, owner: "aiur-team", repository: "aiur", identifier: "2076"}
    issue = %{@issue | tracker_identity: identity}

    opts =
      reconcile_opts() ++
        [
          blocked_ticket_ids_fun: fn -> {:ok, MapSet.new()} end,
          blocked_by_hydrator: fn current -> {:ok, %{current | blocked_by: [@blocker]}} end
        ]

    assert {_, [%Issue{state: "in-progress", lifecycle_status: "deferred"}]} =
             StartupClaimReconciler.reconcile(%State{}, [issue], opts)

    refute_received {:release, _, _, _}
  end

  test "an unavailable dependency read holds an orphan without consuming a release attempt" do
    identity = %TrackerIdentity{kind: :github, owner: "aiur-team", repository: "aiur", identifier: "2076"}
    issue = %{@issue | tracker_identity: identity}
    opts = reconcile_opts() ++ [blocked_ticket_ids_fun: fn -> {:ok, MapSet.new()} end, blocked_by_hydrator: fn _ -> {:error, :timeout} end]

    assert {state, [^issue]} = StartupClaimReconciler.reconcile(%State{}, [issue], opts)
    assert %{attempts: 0, reason: {:declared_wait_unavailable, :timeout}} = state.startup_claim_reconciliation_failures["2076"]
    refute_received {:release, _, _, _}
  end

  test "strand repair leaves a released claim alone while its Command is open" do
    state = %State{
      blocked_ticket_ids: MapSet.new([Commands.decision_ticket_key(@issue)]),
      released_claims: %{@issue.id => %{cause: :runtime_exit}}
    }

    assert ^state =
             StrandedTickets.sync_stranded_ticket_reconciliation(state, [@issue], fn _, _ ->
               flunk("declared waits must not be requeued by strand repair")
             end)
  end

  defp reconcile_opts do
    parent = self()

    [
      grace_ms: 0,
      active_states: ~w(todo in-progress rework),
      ownership_fun: fn _ -> :none end,
      cached_blocked_by_fun: fn _ -> {:error, :cache_miss} end,
      open_pr_fetcher: fn _ -> {:ok, nil} end,
      create_comment_fun: fn _, _ -> :ok end,
      emit_alert_fun: fn _, _ -> :ok end,
      update_issue_state_fun: fn id, target, expected ->
        send(parent, {:release, id, target, expected})
        :ok
      end
    ]
  end
end
