Code.require_file("fixture.ex", __DIR__)

defmodule Aiur.Orchestrator.LifetimeDispatchBudget.EmptyDispatchTest do
  use Aiur.LifetimeDispatchBudgetCase, async: false

  alias Aiur.AgentRunner.LastHandoffError
  alias Aiur.Events.Exchange
  alias Aiur.Issue
  alias Aiur.Orchestrator.Dispatcher.{EmptyDispatch, SharedLeaseDispatch}
  alias Aiur.Orchestrator.{DispatchPolicy, State}

  @moduletag config: """
             tracker:
               kind: memory
               active_states:
                 - todo
                 - in-progress
             agent:
               kind: codex
             """

  test "five dispatches with no new commit and no new Command hold the ticket with one attention (#8831)" do
    issue = %Issue{id: "issue-empty", identifier: "88311", title: "Empty loop", state: "todo", dispatch_authorized?: true}
    topic = "ticket.88311.agent.attention.empty_dispatch"
    assert :ok = Exchange.subscribe(topic)
    LastHandoffError.note("88311", {:no_pr_for_human_review, "Cannot move this ticket to human-review: it has no open pull request"})
    parent = self()
    launch = fn state, _issue, _attempt, _host, _opts -> send(parent, :launched) && state end

    state =
      Enum.reduce(1..4, %State{}, fn _, state ->
        SharedLeaseDispatch.dispatch(state, issue, nil, nil, [evidence: {"sha1", []}], launch)
      end)

    assert_received :launched
    refute EmptyDispatch.holding?(state, issue.id)
    refute_received {:event, %{topic: ^topic}}

    state = SharedLeaseDispatch.dispatch(state, issue, nil, nil, [evidence: {"sha1", []}], launch)

    assert EmptyDispatch.holding?(state, issue.id)
    assert {:skip, :empty_dispatch_hold} = DispatchPolicy.dispatch_decision(issue, state)
    assert_receive {:event, %{:topic => ^topic, "message" => message, "needs_attention" => true}}, 1000
    assert message =~ "5 times in 60 minutes"
    assert message =~ "no open pull request"
    refute_received {:event, %{topic: ^topic}}
  end

  test "a new commit between dispatches resets the count" do
    issue = %Issue{id: "issue-progress", identifier: "88312", state: "todo"}
    now = System.monotonic_time(:millisecond)

    state =
      Enum.reduce(1..8, %State{}, fn n, state ->
        assert {:ok, state} = EmptyDispatch.record(state, issue, now + n, evidence: {"sha#{n}", []})
        state
      end)

    refute EmptyDispatch.holding?(state, issue.id)
  end
end
