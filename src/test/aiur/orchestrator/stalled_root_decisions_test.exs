defmodule Aiur.Orchestrator.StalledRootDecisionsTest do
  use Aiur.DispatcherTestSupport

  alias Aiur.BuildQueue.Hints
  alias Aiur.Commands
  alias Aiur.Commands.Routing.Sweep
  alias Aiur.DecisionStore
  alias Aiur.Orchestrator.FeatureSupply

  setup do
    dir = Aiur.TestSupport.tmp_root!("stalled-root")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)

    store = start_supervised!({DecisionStore, state_dir: dir})
    %{store: store}
  end

  test "a stalled root gets one durable Command with the full impact while all slots are occupied", %{store: store} do
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1, running: %{"99" => %{issue: issue("99"), pid: self()}}}
    root = %{id: "30", identifier: "repo#30", state: "error"}
    issues = [dependent("1", [root, root]), dependent("2", [root]), dependent("3", [root], [])]

    state = observe(state, issues, store)
    assert state.feature_supply.sample.free == 0
    assert [command] = DecisionStore.list(store)
    assert command.ticket.identifier == "repo#30"
    assert command.context.short_summary =~ "Holds 3 dependent"
    assert Enum.map(command.options, & &1.id) == ~w(retry replan split remove_edge close)
    assert {nil, []} = Sweep.run([command], :offline, DateTime.utc_now(), %{}, store)
    assert {:ok, routed} = DecisionStore.get(command.decision_id, store)
    assert Commands.needs_you?(routed)
    refute command.blocking
  end

  test "an updated impact increments the same Command version and identical sweeps are quiet", %{store: store} do
    root = %{id: "30", identifier: "repo#30", state: "error"}
    earlier = [dependent("1", [root])]
    later = [dependent("2", [root]) | earlier]
    state = observe(%State{}, earlier, store)
    assert [original] = DecisionStore.list(store)
    state = observe(state, later, store)
    assert [updated] = DecisionStore.list(store)
    assert updated.decision_id == original.decision_id
    assert updated.version == original.version + 1
    assert updated.context.short_summary =~ "Holds 2 dependent"
    observe(state, Enum.reverse(later), store)
    assert [unchanged] = DecisionStore.list(store)
    assert unchanged.version == updated.version

    answer = %{idempotency_key: "recover-30", expected_version: unchanged.version, option_id: "retry"}

    assert {:ok, %{decision: settled, dispatch_status: :not_dispatched}} =
             DecisionStore.answer(unchanged.decision_id, answer, [actor: %{kind: :operator, id: "test"}], store)

    assert settled.decision_status == :resolved
    assert settled.answer.selected_option_id == "retry"
    observe(state, earlier, store)
    assert [closed] = DecisionStore.list(store)
    assert closed.version == settled.version
    assert closed.decision_status == :resolved
  end

  test "waiting on healthy prerequisites does not create a Command even beside a stalled root", %{store: store} do
    healthy = %{id: "30", identifier: "repo#30", state: "ci-wait"}
    stalled = %{id: "31", identifier: "repo#31", state: "needs-triage"}
    observe(%State{}, [dependent("1", [healthy]), dependent("2", [healthy, stalled])], store)
    assert [%{ticket: %{identifier: "repo#31"}, context: %{short_summary: summary}}] = DecisionStore.list(store)
    assert summary =~ "Holds 1 dependent"
  end

  test "roots in another repository do not alias local ticket numbers", %{store: store} do
    local = %{id: "30", identifier: "30", state: "error", repository: "local/repo"}
    foreign = %{id: "30", identifier: "30", state: "todo", repository: "other/repo", cross_repo?: true}
    observe(%State{}, [dependent("1", [local, foreign]), dependent("2", [foreign])], store)

    commands = Map.new(DecisionStore.list(store), &{&1.ticket.identifier, &1.context.short_summary})
    assert map_size(commands) == 2
    assert commands["30"] =~ "Holds 1 dependent"
    assert commands["other/repo#30"] =~ "Holds 2 dependent"
  end

  test "a CI draft stall raises a Command and a manually parked dependent does not add to the impact", %{store: store} do
    state = %State{ci_lifecycle: %{ci_wait_draft_alerts: MapSet.new(["repo#30"])}}
    draft = %{id: "30", identifier: "repo#30", state: "ci-wait"}
    live = dependent("1", [draft])
    parked = %{dependent("2", [draft]) | paused: true}
    Hints.create_table()
    Enum.each([live, parked], &:ets.insert(Hints.table_name(), {&1.id, {0, 0}, false, :pr_merged}))

    observe(state, [live, parked], store)

    assert [%{context: %{short_summary: summary}}] = DecisionStore.list(store)
    assert summary =~ "without a viable pull request handoff"
    assert summary =~ "Holds 1 dependent"
  end

  defp observe(state, issues, store), do: FeatureSupply.observe(state, issues, decision_store: store, record: fn _, _ -> :ok end)

  defp dependent(id, blockers, labels \\ ["feature:test"]), do: %{issue(id) | blocked_by: blockers, labels: labels}
end
