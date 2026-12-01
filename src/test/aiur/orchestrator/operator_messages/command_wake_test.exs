defmodule Aiur.Orchestrator.OperatorMessages.CommandWakeTest do
  use Aiur.TestSupport

  import Aiur.OrchestratorLifecycleSupport, only: [base_state: 1, memory_tracker!: 1, resume_refresh_tracker!: 1, running_entry: 3]

  alias Aiur.{AgentQueueStore, Decision, DecisionAnswer, DecisionDispatch, DecisionValidation, Issue, Tracker}
  alias Aiur.Opencode.ActiveTurns
  alias Aiur.Orchestrator.Dispatcher
  alias Aiur.Orchestrator.OperatorMessages.Calls

  test "an answer moves a ci-wait ticket to rework with its input ready for the next worker" do
    ticket = %Issue{id: "780", identifier: "780", title: "Queued answer", state: "ci-wait", selected_backend: "codex"}
    memory_tracker!([ticket])
    decision = answered_command(ticket.identifier)

    assert {{:ok, %{item: item}}, state} = deliver(decision, base_state(effective_concurrent_agents: 4))
    assert_receive {:memory_tracker_state_update, "780", "rework"}, 1_000
    assert {:ok, [%Issue{state: "rework"} = rework]} = Tracker.fetch_issue_states_by_ids(["780"])
    assert state.queued_demand_hints["780"] > state.poll_cycles_completed

    id = item.id
    assert {{:ok, %{status: :duplicate, item: %{id: ^id}}}, next} = deliver(decision, state)
    assert Enum.map(AgentQueueStore.list_pending(next.queue_store, "780"), & &1.id) == [id]
    refute_received {:memory_tracker_state_update, "780", _}

    parent = self()

    dispatched =
      Dispatcher.dispatch_issue(next, rework, nil, nil,
        blocked_by_hydrator: &{:ok, &1},
        runner: fn issue, _recipient, _opts -> send(parent, {:next_worker, issue.identifier}) end
      )

    assert dispatched.dispatch_declines == %{}
    assert_receive {:next_worker, "780"}, 1_000
    assert {_, %{id: ^id, body: %{text: text}}} = AgentQueueStore.claim_next_deliverable(dispatched.queue_store, "780")
    assert text =~ "Selected option `continue`: Continue"
  end

  test "a non-blocking answer becomes follow-up input while a worker has a turn in flight" do
    ticket = %Issue{id: "781", identifier: "781", state: "in-progress"}
    memory_tracker!([ticket])
    :ok = ActiveTurns.put("781", "turn-1")
    on_exit(fn -> ActiveTurns.mark_closed("781", "turn-1", :test_done) end)
    state = base_state(running: %{"781" => running_entry("781", "781", :working)})

    assert {{:ok, %{item: item}}, next} = deliver(answered_command("781"), state)
    id = item.id
    assert_received {:agent_queue_updated, "781", ^id, false}
    assert {_, %{id: ^id, body: %{text: text}}} = AgentQueueStore.claim_next_deliverable(next.queue_store, "781")
    assert text =~ "Selected option `continue`: Continue"
    refute_received {:memory_tracker_state_update, "781", _}
  end

  test "a refused wake records the tracker reason and leaves the answer queued" do
    reason = {:github, :rate_limited, %{retry_after: 15}}
    resume_refresh_tracker!([{:error, reason}])
    previous = Application.get_env(:aiur, :signal)
    Application.put_env(:aiur, :signal, alert_sink: __MODULE__.AlertSink)
    on_exit(fn -> Application.put_env(:aiur, :signal, previous) end)

    assert {{:ok, %{item: item}}, state} = deliver(answered_command("782"), base_state([]))
    assert_received {:command_wake_alert, "ticket.782.agent.attention.command_wake_refused", opts}
    assert opts[:durable]
    assert opts[:reason] =~ "queue item #{item.id}"
    assert opts[:reason] =~ inspect(reason)
    assert Enum.map(AgentQueueStore.list_pending(state.queue_store, "782"), & &1.id) == [item.id]
  end

  defmodule AlertSink do
    def emit_custom(topic, _message, opts), do: send(self(), {:command_wake_alert, topic, opts})
  end

  defp deliver(decision, state) do
    result =
      DecisionDispatch.dispatch(decision,
        attempt_id: "attempt-1",
        send_fun: fn _server, identifier, payload ->
          {:reply, reply, next} = Calls.send_correlated_operator_message_call(state, identifier, payload)
          send(self(), {:after_enqueue, next})
          reply
        end
      )

    assert_received {:after_enqueue, next}
    {result, next}
  end

  defp answered_command(identifier) do
    {:ok, %Decision{} = decision} =
      DecisionValidation.normalize(
        %{
          "question" => "Continue work?",
          "blocking" => false,
          "options" => [%{"id" => "continue", "label" => "Continue"}, %{"id" => "stop", "label" => "Stop"}],
          "recommendation" => %{"option_id" => "continue", "reason" => "Keep working"}
        },
        ticket: %{identifier: identifier},
        source: %{agent_id: "worker-#{identifier}", session_id: "session-1"},
        now: DateTime.utc_now()
      )

    {:ok, answer} =
      DecisionAnswer.normalize(%{"idempotency_key" => "answer-1", "expected_version" => decision.version, "option_id" => "continue"},
        decision_id: decision.decision_id,
        decision_version: decision.version,
        options: decision.options,
        actor: %{kind: :operator, id: "operator-1"},
        now: DateTime.utc_now()
      )

    %{decision | answer: answer, decision_status: :decided}
  end
end
