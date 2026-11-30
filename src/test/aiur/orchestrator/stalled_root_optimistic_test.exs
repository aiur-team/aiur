defmodule Aiur.Orchestrator.StalledRootOptimisticTest do
  use Aiur.TestSupport

  alias Aiur.Issue
  alias Aiur.Orchestrator.{OptimisticGuardEffects, OptimisticLedger, StalledRootOptimistic, State}

  @opts [repository: "owner/game", now_ms: 2_000]
  @merged_at 1_000

  setup do
    :ok = Supervisor.terminate_child(Aiur.Supervisor, OptimisticLedger)
    on_exit(fn -> Supervisor.restart_child(Aiur.Supervisor, OptimisticLedger) end)

    root = Aiur.TestSupport.tmp_root!("stalled-root-optimistic")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    start_supervised!({OptimisticLedger, [path: Path.join(root, "starts.json")]})
    :ok
  end

  test "groups still-parked dependents under a processed merge using the local root identity" do
    issues = for id <- ~w(11 12), do: guard_parked(id, "10")
    assert :ok = OptimisticLedger.record_blocker_merge("10", @merged_at)
    assert {:ok, []} = StalledRootOptimistic.roots(%State{}, issues, @opts)

    Enum.each(issues, &publish_merged_notice(&1.identifier, "10"))

    assert {:ok, [root]} = StalledRootOptimistic.roots(%State{}, issues, @opts)
    assert root.key == {"owner/game", "10"}
    assert root.identifier == "10"
    assert root.url == "https://github.com/owner/game/issues/10"
    assert root.dependent_ids == MapSet.new(~w(11 12))
    assert root.held_count == 2
    assert root.optimistic_park?
    refute root.recovery_pending?
    assert root.pr_number == 77
    assert root.pr_stage == :pr_merged
  end

  test "a pending recovery preserves its parked root and a merged notice alone does not establish a guard park" do
    stranded = guard_parked("11", "10")
    manual_hold = %{guard_parked("12", "10") | labels: ["agent:parked", "human:todo"]}
    recovering = guard_parked("13", "10")
    released = %{guard_parked("14", "10") | parked: false, labels: []}
    manual_park = start_attempt("15", "10")
    tick = make_ref()
    state = %State{tracker_tasks: %{tick => %{key: {:optimistic_recovery, "13"}}}}

    assert :ok = OptimisticLedger.record_blocker_merge("10", @merged_at)
    publish_merged_notice("15", "10")

    for issue <- [stranded, manual_hold, recovering, released] do
      assert :ok = OptimisticLedger.update_blocker(issue.identifier, "10", %{guard_observation: %{"confirmed?" => true, "pr_merged" => true}})
    end

    assert {:ok, [root]} = StalledRootOptimistic.roots(state, [stranded, manual_hold, recovering, released, manual_park], @opts)
    assert root.dependent_ids == MapSet.new(~w(11 13))
    assert root.held_count == 2
    refute root.recovery_pending?

    assert {:ok, [pending]} = StalledRootOptimistic.roots(state, [recovering], @opts)
    assert pending.key == root.key
    assert pending.dependent_ids == MapSet.new(["13"])
    assert pending.recovery_pending?
  end

  defp guard_parked(ticket, blocker) do
    issue = start_attempt(ticket, blocker)
    assert :ok = OptimisticLedger.begin_park(ticket, blocker, :pr_closed_unmerged, 500)
    assert :ok = OptimisticLedger.update_blocker(ticket, blocker, %{park_complete: true})
    issue
  end

  defp start_attempt(ticket, blocker) do
    assert :ok =
             OptimisticLedger.record_start(ticket, %{
               attempt_id: "stalled-root-#{ticket}",
               start_trigger: :pr_opened,
               started_at_ms: 100,
               blockers: [%{"id" => blocker, "pr_number" => 77}]
             })

    %Issue{id: ticket, identifier: ticket, parked: true, labels: ["agent:parked"]}
  end

  defp publish_merged_notice(ticket, blocker) do
    OptimisticGuardEffects.execute(%State{}, {:merged_notice, ticket, blocker}, attention: fn _, _, _ -> :ok end)
  end
end
