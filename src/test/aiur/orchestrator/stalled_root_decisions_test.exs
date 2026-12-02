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
    %{store: store, dir: dir}
  end

  test "feature supply completes when its stalled-root Command list times out", %{store: store} do
    :ok = :sys.suspend(store)

    try do
      sweep = Task.async(fn -> observe(%State{}, [], store) end)
      assert {:ok, %State{feature_supply: %{held_roots: []}}} = await_sweep(sweep)
      {:messages, messages} = Process.info(store, :messages)
      assert Enum.any?(messages, &match?({:"$gen_call", _, :list}, &1))
    after
      :ok = :sys.resume(store)
    end
  end

  test "feature supply completes when its stalled-root Command request times out", %{store: store} do
    root = %{id: "30", identifier: "repo#30", state: "error"}
    issues = [dependent("1", [root])]
    :ok = :sys.suspend(store)

    try do
      sweep = Task.async(fn -> observe(%State{}, issues, store, guard_records: fn -> {:error, :unavailable} end) end)
      assert {:ok, %State{feature_supply: %{held_roots: [%{id: "30"}]}}} = await_sweep(sweep)

      {:messages, messages} = Process.info(store, :messages)
      requests = for {:"$gen_call", _from, {:request, payload, opts}} <- messages, do: {payload, opts}
      assert [{%{kind: "stalled_root"}, opts}] = requests
      assert opts[:ticket].identifier == "repo#30"
    after
      :ok = :sys.resume(store)
    end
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

  test "confirmed recovery withdraws the Command from Needs you but stale and paused sweeps preserve it", %{store: store} do
    root = %{id: "30", identifier: "repo#30", state: "error"}
    state = observe(%State{}, [dependent("1", [root])], store)
    assert [command] = DecisionStore.list(store)
    assert {nil, []} = Sweep.run([command], :offline, DateTime.utc_now(), %{}, store)

    stale = Map.put(root, :observed_at_ms, System.system_time(:millisecond) - :timer.hours(24))
    observe(state, [dependent("1", [stale])], store)
    assert {:ok, waiting} = DecisionStore.get(command.decision_id, store)
    assert Commands.needs_you?(waiting)

    recovered = %{issue("30") | state: "todo"}
    issues = [recovered, dependent("1", [%{root | state: "todo"}])]
    observe(%{state | globally_paused: true}, issues, store)
    assert {:ok, %{decision_status: :open}} = DecisionStore.get(command.decision_id, store)

    observe(%State{}, issues, store)
    assert {:ok, retired} = DecisionStore.get(command.decision_id, store)
    assert retired.decision_status == :moot
    refute Commands.needs_you?(retired)
  end

  test "an answered root can stall again after confirmed recovery and a store restart", %{store: store, dir: dir} do
    root = %{id: "30", identifier: "repo#30", state: "error"}
    held = [dependent("1", [root])]
    state = observe(%State{}, held, store)
    assert [first] = DecisionStore.list(store)
    answer = %{idempotency_key: "retry-first-episode", expected_version: first.version, option_id: "retry"}
    assert {:ok, %{decision: %{decision_status: :resolved}}} = DecisionStore.answer(first.decision_id, answer, [actor: %{kind: :operator, id: "test"}], store)

    observe(state, held, store)
    assert [%{decision_id: id, decision_status: :resolved}] = DecisionStore.list(store)
    assert id == first.decision_id

    observe(state, [dependent("1", [])], store)
    assert {:ok, %{decision_status: :moot, answer: %{selected_option_id: "retry"}}} = DecisionStore.get(first.decision_id, store)
    assert :ok = stop_supervised(DecisionStore)
    store = start_supervised!({DecisionStore, state_dir: dir})

    state = observe(%State{}, held, store)
    observe(state, held, store)
    assert [next] = Enum.filter(DecisionStore.list(store), &(&1.decision_status == :open))
    assert next.source_id == first.source_id
    assert next.decision_id != first.decision_id
    assert next.answer == nil
    assert {nil, []} = Sweep.run([next], :offline, DateTime.utc_now(), %{}, store)
    assert {:ok, routed} = DecisionStore.get(next.decision_id, store)
    assert Commands.needs_you?(routed)
  end

  test "two stranded optimistic parks after a merge share one Command that clears after release", %{store: store} do
    now = System.system_time(:millisecond)
    blocker = %{"id" => "repo#30", "park_complete" => true, "merged_at_ms" => now - 1, "merged_notice_emitted" => true}
    parked = for id <- ["1", "2"], do: %{issue(id) | parked: true}
    rows = for ticket <- parked, do: %{"ticket" => ticket.identifier, "status" => "parked", "blockers" => [blocker]}
    opts = [guard_records: fn -> {:ok, rows} end]

    state = observe(%State{}, parked, store, opts)
    assert [command] = DecisionStore.list(store)
    assert command.ticket.identifier == "repo#30"
    assert command.context.short_summary =~ "Holds 2 dependent"

    observe(state, Enum.map(parked, &%{&1 | parked: false}), store, opts)
    assert {:ok, %{decision_status: :moot}} = DecisionStore.get(command.decision_id, store)
  end

  defp observe(state, issues, store, opts \\ []) do
    FeatureSupply.observe(state, issues, Keyword.merge([decision_store: store, guard_records: fn -> {:ok, []} end, record: fn _, _ -> :ok end], opts))
  end

  defp await_sweep(task), do: Task.yield(task, 2_000) || Task.shutdown(task, :brutal_kill)

  defp dependent(id, blockers, labels \\ ["feature:test"]), do: %{issue(id) | blocked_by: blockers, labels: labels}
end
