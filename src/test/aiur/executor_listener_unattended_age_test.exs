defmodule Aiur.ExecutorListenerUnattendedAgeTest do
  use Aiur.TestSupport

  alias Aiur.{Commands, DecisionValidation, ExecutorListener}

  test "the daemon timer opens one age alert without an Executor or an inbox waiter" do
    parent = self()
    now = DateTime.utc_now()
    decision = blocking_decision(DateTime.add(now, -46, :minute))
    older = %{decision | created_at: DateTime.add(now, -106, :minute)}
    older_at = older.created_at
    {:ok, clock} = Agent.start_link(fn -> decision end)

    alert_topic = Commands.decision_stale_topic(decision)

    escalation = [
      now: now,
      decisions_fun: fn ->
        candidate = Agent.get(clock, & &1)
        send(parent, {:age_pass, candidate.created_at})
        {:ok, [candidate]}
      end,
      condition_states_fun: fn _topics -> %{} end,
      gates_fun: fn _ticket -> 0 end,
      wake_fun: fn _record -> :ok end,
      alert_fun: fn topic, options ->
        send(parent, {:age_alert, topic, options[:needs_attention]})
        :ok
      end
    ]

    pid =
      start_supervised!({ExecutorListener, name: __MODULE__, patterns: [], reconcile?: false, escalation_interval_ms: 10, escalation: escalation})

    assert_receive {:age_alert, ^alert_topic, true}, 500
    Agent.update(clock, fn _ -> older end)
    assert_receive {:age_pass, ^older_at}, 500
    :sys.get_state(pid)
    refute_received {:age_alert, ^alert_topic, _}
  end

  defp blocking_decision(created_at) do
    {:ok, decision} =
      DecisionValidation.normalize(
        %{
          "question" => "Keep the release?",
          "blocking" => true,
          "authority" => "human_required",
          "context" => %{"authority_basis" => "product"},
          "source_id" => "unattended-age"
        },
        ticket: %{identifier: "8305", title: "Unattended alerts", url: nil},
        source: %{agent_id: "agent", session_id: "unattended-age", event_id: nil},
        now: created_at
      )

    decision
  end
end
