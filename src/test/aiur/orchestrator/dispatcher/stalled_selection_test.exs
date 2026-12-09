defmodule Aiur.Orchestrator.Dispatcher.StalledSelectionTest do
  use Aiur.DispatcherTestSupport

  test "a repeatedly selected ticket raises one attention and gives way to a healthy ticket" do
    stuck = %{issue("stuck") | priority: 1, selected_backend: "codex"}
    ready = %{issue("ready") | priority: 2, selected_backend: "codex"}
    :ok = AgentPubSub.subscribe_agent(stuck.identifier)
    name = "ticket.#{stuck.identifier}.agent.attention.dispatch-selection-stalled"
    resolved = name <> ".resolved"
    parent = self()

    opts = [
      issue_fetcher: fn
        ["stuck"] ->
          send(parent, :validated_stuck)
          {:ok, []}

        ["ready"] ->
          {:ok, [ready]}
      end,
      blocked_by_hydrator: fn value -> {:ok, value} end,
      runner: fn dispatched, _, _ ->
        send(parent, {:started, dispatched.id})
        :ok
      end
    ]

    state =
      Enum.reduce(1..3, %State{max_concurrent_agents: 1, effective_concurrent_agents: 1}, fn _, state ->
        next = Dispatcher.choose_issues(state, [stuck], opts)
        assert_received :validated_stuck
        next
      end)

    assert_receive {:alert, %{name: ^name, needs_attention: true, reason: reason}}, 1_000
    assert reason =~ "missing_after_revalidation"

    next = Dispatcher.choose_issues(state, [ready, stuck], opts)
    assert_receive {:started, "ready"}, 1_000
    assert Map.has_key?(next.running, ready.id)
    refute_received :validated_stuck

    cooled =
      Enum.reduce(1..3, state, fn _, current ->
        next = Dispatcher.choose_issues(current, [stuck], opts)
        refute_received :validated_stuck
        next
      end)

    Dispatcher.choose_issues(cooled, [stuck], opts)
    assert_received :validated_stuck
    refute_receive {:alert, %{name: ^name, needs_attention: true}}, 50

    recovered = Dispatcher.choose_issues(cooled, [stuck], Keyword.put(opts, :issue_fetcher, fn ["stuck"] -> {:ok, [stuck]} end))
    assert_receive {:started, "stuck"}, 1_000
    assert Map.has_key?(recovered.running, stuck.id)
    assert_receive {:alert, %{name: ^resolved, needs_attention: false}}, 1_000
  end
end
