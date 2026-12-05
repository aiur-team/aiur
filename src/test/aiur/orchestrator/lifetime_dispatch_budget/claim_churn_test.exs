Code.require_file("fixture.ex", __DIR__)

defmodule Aiur.Orchestrator.LifetimeDispatchBudget.ClaimChurnTest do
  use Aiur.LifetimeDispatchBudgetCase, async: false

  alias Aiur.{DispatchBudgetStore, Issue, Orchestrator}
  alias Aiur.Events.Exchange
  alias Aiur.Orchestrator.Dispatcher.{ClaimChurn, SharedLeaseDispatch}
  alias Aiur.Orchestrator.{DispatchPolicy, StartupClaimReconciler, State}

  @moduletag config: """
             tracker:
               kind: memory
               active_states:
                 - todo
                 - in-progress
             agent:
               kind: codex
               max_dispatches_per_ticket: 10
             """

  test "three orphan claim cycles leave lifetime spend intact and back off further flips" do
    issue = %Issue{id: "issue-churn", identifier: "87201", title: "Churning claim", state: "in-progress", dispatch_authorized?: true}
    todo = %{issue | state: "todo"}
    topic = "ticket.87201.agent.attention.claim_churn"
    assert :ok = Exchange.subscribe(topic)
    assert :ok = DispatchBudgetStore.put_lifetime(issue.id, 1)

    now = System.monotonic_time(:millisecond)
    {state, [_]} = reconcile(%State{}, todo, now - :timer.minutes(12))
    state = run_release_cycles(state, issue, now)

    assert_receive {:event, %{:topic => ^topic, "message" => message, "needs_attention" => true}}, 1000
    assert message =~ "87201"
    assert message =~ "6 times in 30 minutes"
    assert {:skip, :claim_churn_backoff} = DispatchPolicy.dispatch_decision(todo, state)

    held = SharedLeaseDispatch.dispatch(state, todo, nil, nil, [], fn _, _, _, _, _ -> flunk("churning claim must not start a worker") end)
    assert held.dispatch_declines[issue.id] == :claim_churn_backoff

    {state, [^issue]} =
      reconcile(state, issue, now + 1, update_issue_state_fun: fn _, _, _ -> flunk("churning orphan must not flip again during backoff") end)

    refute_received {:event, %{topic: ^topic}}
    assert {:ok, 1} = DispatchBudgetStore.lifetime(issue.id)

    {_state, [%Issue{state: "todo"}]} = reconcile(state, issue, now + :timer.minutes(30))
    assert_receive {:released, "87201"}, 1000
  end

  test "a current runner bills once and interrupts the sequence of flips without work" do
    todo = %Issue{id: "issue-turn", identifier: "87202", state: "todo"}
    active = %{todo | state: "in-progress"}
    now = System.monotonic_time(:millisecond)
    state = %State{running: %{todo.id => %{pid: self()}}}

    state =
      [todo, active, todo, active, todo, active]
      |> Enum.with_index(now - 10)
      |> Enum.reduce(state, fn {issue, at}, state -> ClaimChurn.observe(state, issue, at) end)

    other_runner = start_supervised!({Agent, fn -> :ok end})
    {:noreply, stale} = Orchestrator.handle_info({:worker_turn_attempted, todo.id, other_runner}, state)
    assert stale == state
    assert {:ok, 0} = DispatchBudgetStore.lifetime(todo.id)

    turn = {:worker_turn_attempted, todo.id, self()}
    assert {:noreply, state} = Orchestrator.handle_info(turn, state)
    assert {:noreply, state} = Orchestrator.handle_info(turn, state)
    assert {:ok, 1} = DispatchBudgetStore.lifetime(todo.id)

    next = ClaimChurn.observe(state, todo, System.monotonic_time(:millisecond) + 1)
    refute ClaimChurn.holding?(next, todo.id)
  end

  test "intervening tracker states do not hide flips from the churn window" do
    issue = %Issue{id: "issue-interleaved", identifier: "87203"}
    now = System.monotonic_time(:millisecond)

    states = List.duplicate(["todo", "in-progress", "ci-wait"], 6) |> List.flatten()

    observed =
      states
      |> Enum.with_index(now - length(states))
      |> Enum.reduce(%State{}, fn {label, at}, state -> ClaimChurn.observe(state, %{issue | state: label}, at) end)

    assert ClaimChurn.holding?(observed, issue.id, now)
  end

  test "flips older than the observation window do not trigger a backoff" do
    todo = %Issue{id: "issue-slow-flips", identifier: "87205", state: "todo"}
    active = %{todo | state: "in-progress"}
    now = System.monotonic_time(:millisecond)

    observed =
      [todo, active, todo, active, todo, active]
      |> Enum.with_index(now - :timer.minutes(31))
      |> Enum.reduce(%State{}, fn {issue, at}, state -> ClaimChurn.observe(state, issue, at) end)

    next = ClaimChurn.observe(observed, todo, now)
    refute ClaimChurn.holding?(next, todo.id, now)
  end

  defp run_release_cycles(state, issue, now) do
    Enum.reduce([now - :timer.minutes(8), now - :timer.minutes(4), now], state, fn at, state ->
      {state, [%Issue{state: "todo"}]} = reconcile(state, issue, at)
      assert_receive {:released, "87201"}, 1000
      state
    end)
  end

  defp reconcile(state, issue, now, overrides \\ []) do
    opts = [
      now_ms: now,
      grace_ms: 0,
      ownership_fun: fn _ -> :none end,
      forced_target: "todo",
      create_comment_fun: fn _, _ -> :ok end,
      emit_alert_fun: fn _, _ -> :ok end,
      update_issue_state_fun: fn id, "todo", "in-progress" ->
        send(self(), {:released, id})
        :ok
      end
    ]

    StartupClaimReconciler.reconcile(state, [issue], Keyword.merge(opts, overrides))
  end
end
