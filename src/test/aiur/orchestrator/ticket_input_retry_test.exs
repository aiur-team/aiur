defmodule Aiur.Orchestrator.TicketInputRetryTest do
  use ExUnit.Case, async: false

  alias Aiur.{AgentQueueStore, Issue, Orchestrator}
  alias Aiur.Orchestrator.{OperatorMessages, State, TicketInput}

  setup do
    for {key, value} <- [comment_rework_retry_delay_ms: 0, comment_rework_max_attempts: 2] do
      previous = Application.fetch_env(:aiur, key)
      Application.put_env(:aiur, key, value)

      on_exit(fn ->
        case previous do
          {:ok, value} -> Application.put_env(:aiur, key, value)
          :error -> Application.delete_env(:aiur, key)
        end
      end)
    end

    :ok
  end

  test "transient issue lookup failure retries through the orchestrator and delivers the edit" do
    edit = edit(221)
    identifier = "221"
    state = state()

    fetch = fn [^identifier] ->
      if Process.put(:looked_up, true), do: {:ok, [issue(identifier)]}, else: {:error, :timeout}
    end

    opts = opts(ticket_input_issue_fetcher: fetch)
    pending = TicketInput.route(state, identifier, edit, opts)
    refute AgentQueueStore.queued_event_id?(pending.queue_store, edit.id)

    delivered = retry(pending, identifier, 2)

    assert_received {:state_write, "issue-221", "rework", "ci-wait"}
    assert AgentQueueStore.queued_event_id?(delivered.queue_store, edit.id)
    assert Map.fetch!(delivered.queued_demand_hints, identifier) > delivered.poll_cycles_completed
    assert delivered.comment_rework_retries == %{}
  end

  test "failed state write retries using current labels before waking a worker" do
    identifier = "222"
    edit = edit(222)

    fetch = fn [^identifier] ->
      current = issue(identifier)
      {:ok, [if(Process.put(:checked_hold, true), do: %{current | paused: true}, else: current)]}
    end

    opts =
      opts(
        ticket_input_issue_fetcher: fetch,
        ticket_input_state_writer: fn "issue-222", "rework", options ->
          assert "agent:paused" in options[:refuse_labels]
          send(self(), :attempted_write)
          {:error, :timeout}
        end
      )

    pending = TicketInput.route(state(), identifier, edit, opts)
    assert_received :attempted_write
    delivered = retry(pending, identifier, 2)

    refute_received :attempted_write
    assert delivered.comment_rework_retries == %{}
    assert delivered.queued_demand_hints == %{}
    assert_one_edit(delivered, identifier, edit)
  end

  test "exhausted state write publishes durable attention and preserves exactly one queued edit" do
    identifier = "223"
    edit = edit(223)
    topic = "ticket.223.agent.attention.ticket_input_wake_failed"

    opts =
      opts(
        ticket_input_state_writer: fn "issue-223", "rework", _ ->
          send(self(), :attempted_write)
          {:error, :timeout}
        end,
        emit_alert_fun: fn name, options -> send(self(), {:alert, name, options}) end
      )

    pending = TicketInput.route(state(), identifier, edit, opts)
    assert_received :attempted_write
    refute_received {:alert, _, _}
    delivered = retry(pending, identifier, 2)

    assert_received :attempted_write
    assert_received {:alert, ^topic, alert}
    assert alert[:needs_attention] and alert[:durable]
    assert alert[:reason] =~ "2 attempt(s)"
    assert delivered.comment_rework_retries == %{}
    assert_one_edit(delivered, identifier, edit)
  end

  test "fresh operator input queues and demands reconciliation for an orphaned claim" do
    identifier = "224"
    edit = edit(224)
    opts = opts(ticket_input_issue_fetcher: fn [^identifier] -> {:ok, [%{issue(identifier) | state: "in-progress"}]} end)

    delivered = TicketInput.route(%{state() | poll_check_in_progress: false}, identifier, edit, opts)

    refute_received {:state_write, _, _, _}
    assert_receive {:tick, token}, 1_000
    assert token == delivered.tick_token
    assert Map.fetch!(delivered.queued_demand_hints, identifier) > delivered.poll_cycles_completed
    assert_one_edit(delivered, identifier, edit)
  end

  defp retry(pending, identifier, attempt) do
    assert map_size(pending.comment_rework_retries) == 1
    assert_receive {:retry_comment_rework, ^identifier, _source, _event, ^attempt} = message, 1_000
    assert {:noreply, delivered} = Orchestrator.handle_info(message, pending)
    delivered
  end

  defp assert_one_edit(state, identifier, edit) do
    assert {:reply, {:ok, %{body: %{events: [queued_edit]}}}, claimed} = OperatorMessages.claim_next_checkpoint_queue_item_call(state, identifier)
    assert queued_edit.id == edit.id
    assert {:reply, :empty, _} = OperatorMessages.claim_next_checkpoint_queue_item_call(claimed, identifier)
  end

  defp state, do: %State{queue_store: AgentQueueStore.new(), poll_check_in_progress: true}

  defp edit(id) do
    %{id: id, topic: "ticket.#{id}.issue.body_edited", ticket_input: :description, source: :github, author_trusted?: true, message: "Use the new scope."}
  end

  defp issue(identifier), do: %Issue{id: "issue-#{identifier}", identifier: identifier, state: "ci-wait"}

  defp opts(overrides) do
    Keyword.merge(
      [
        ticket_input_issue_fetcher: fn [identifier] -> {:ok, [issue(identifier)]} end,
        open_pr_fetcher: fn _identifier -> {:ok, %{"number" => 901}} end,
        queued_approval_fetcher: fn %{"number" => 901} -> {:ok, false} end,
        ticket_input_state_writer: fn id, target, opts ->
          send(self(), {:state_write, id, target, opts[:expected_state]})
          :ok
        end
      ],
      overrides
    )
  end
end
