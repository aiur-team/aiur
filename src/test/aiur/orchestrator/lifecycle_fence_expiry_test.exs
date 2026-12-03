defmodule Aiur.Orchestrator.LifecycleFenceExpiryTest do
  use Aiur.TestSupport

  import ExUnit.CaptureIO

  alias Aiur.{AgentControlCLI, AgentPubSub, AgentQueue, AgentQueueStore, AlertFeed, Issue, Workflow}
  alias Aiur.Orchestrator.{AgentTeardown, Dispatcher, LifecycleFence, LifecycleFenceExpiry, OperatorMessages, PauseResume, RetryEngine, State, StatusReport, TrackerTasks, WaitingReason}
  alias Aiur.Orchestrator.OperatorMessages.HeldReads

  test "a review digest starts completed replacement without waiting for fence expiry" do
    {state, issue, _} = fenced_state(:completed)
    state = %{state | snapshot_key: self()}
    event = %{id: 99, topic: "ticket.#{issue.identifier}.pr.review_comment", author_trusted?: true, comment: %{"body" => "fix this", "state" => "CHANGES_REQUESTED"}}
    {:reply, :ok, next} = OperatorMessages.enqueue_event_digest_call(state, issue.identifier, event)
    assert Enum.any?(next.tracker_tasks, fn {_, job} -> job.key == {:completed_revalidation, issue.id} end)
    [digest] = Enum.filter(Map.values(next.queue_store.items), &(&1.event_type == :events_digest))
    assert digest.body.events == [event]
    assert MapSet.member?(next.running[issue.id].lifecycle_fence.pending_item_ids, digest.id)
    TrackerTasks.stop(next)
  end

  test "a never-acknowledged fence expires on the dispatch poll and dispatches rework with its input" do
    {state, issue, item} = fenced_state(:completed)
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "memory", tracker_active_states: ["todo", "in-progress", "rework"])
    Application.put_env(:aiur, :memory_tracker_issues, [issue])
    assert {:fenced, _} = LifecycleFence.reconcile_observed_state(state, issue)
    {store, _} = AgentQueueStore.claim_next_deliverable(state.queue_store, issue.identifier)
    state = %{state | queue_store: store}
    state = put_in(state.running[issue.id].lifecycle_fence.opened_at, DateTime.add(DateTime.utc_now(), -120, :second))
    parent = self()

    next =
      Dispatcher.maybe_dispatch(
        state,
        fn current ->
          assert :admit = LifecycleFence.reconcile_observed_state(current, issue)
          refute Map.has_key?(current.running[issue.id], :lifecycle_fence)

          PauseResume.dispatch_completed_replacement(current, current.running[issue.id], issue,
            admit_fun: fn current, _, _ -> {:ok, current} end,
            replace_fun: fn current, entry, issue, host ->
              PauseResume.replace_admitted_completed_entry(current, entry, issue, host, fn current, issue, attempt, host ->
                Dispatcher.do_dispatch_issue(current, issue, attempt, host,
                  rework_head_sha: "head",
                  runner: fn dispatched, _, _ ->
                    send(parent, {:rework_dispatched, dispatched})

                    receive do
                      :stop -> :ok
                    end
                  end
                )
              end)
            end
          )
        end,
        fn current -> {:ok, current} end
      )

    runner_pid = next.running[issue.id].pid
    on_exit(fn -> if Process.alive?(runner_pid), do: Process.exit(runner_pid, :kill) end)
    receive_barrier({:rework_dispatched, dispatched})
    assert dispatched.id == issue.id
    assert dispatched.state == "rework"
    assert next.running[issue.id].control.status == :working
    {_, delivered} = AgentQueueStore.claim_next_deliverable(next.queue_store, issue.identifier)
    assert delivered.id == item.id
    assert delivered.body == item.body
    assert delivered.provider_delivered_at == nil
    [alert] = Enum.filter(AlertFeed.list(), &(&1["topic"] == "ticket.#{issue.identifier}.agent.lifecycle_fence_expired"))
    assert alert["reason"] =~ "pending_item_ids=[#{item.id}]"
    assert alert["needs_attention"] == true
  end

  test "the two-minute boundary releases a completed fence exactly once" do
    {state, issue, item} = fenced_state(:completed)
    {store, _} = AgentQueueStore.claim_next_deliverable(state.queue_store, issue.identifier)
    state = %{state | queue_store: store}
    opened_at = state.running[issue.id].lifecycle_fence.opened_at
    assert LifecycleFenceExpiry.reconcile(state, DateTime.add(opened_at, 119, :second)) == state
    next = LifecycleFenceExpiry.reconcile(state, DateTime.add(opened_at, 120, :second))
    refute Map.has_key?(next.running[issue.id], :lifecycle_fence)
    assert AgentQueueStore.get(next.queue_store, item.id).status == :pending
    assert LifecycleFenceExpiry.reconcile(next, DateTime.add(opened_at, 121, :second)) == next
  end

  test "completed workers retry failed input without replaying acknowledged delivery" do
    {state, issue, item} = fenced_state(:completed)
    {store, _} = AgentQueueStore.mark_failed(state.queue_store, item.id, :provider_down)
    {store, acknowledged} = AgentQueueStore.enqueue(store, AgentQueue.operator_message(issue.identifier, "acknowledged"))
    {store, _} = AgentQueueStore.claim_next_deliverable(store, issue.identifier)
    {store, _} = AgentQueueStore.mark_provider_delivered(store, acknowledged.id, %{turn_id: "turn"})
    state = LifecycleFence.protect_queued_item(%{state | queue_store: store}, issue.identifier, acknowledged)
    opened_at = state.running[issue.id].lifecycle_fence.opened_at
    next = LifecycleFenceExpiry.reconcile(state, DateTime.add(opened_at, 120, :second))
    assert AgentQueueStore.get(next.queue_store, item.id).status == :pending
    assert AgentQueueStore.get(next.queue_store, acknowledged.id) == AgentQueueStore.get(store, acknowledged.id)
  end

  test "new input and observed rework do not renew an existing delivery deadline" do
    {state, issue, _} = fenced_state(:working)
    opened_at = DateTime.add(DateTime.utc_now(), -60, :second)
    state = put_in(state.running[issue.id].lifecycle_fence.opened_at, opened_at)
    state = put_in(state.running[issue.id].lifecycle_fence.authoritative_state, "in-progress")
    {store, second} = AgentQueueStore.enqueue(state.queue_store, AgentQueue.operator_message(issue.identifier, "second"))
    state = LifecycleFence.protect_queued_item(%{state | queue_store: store}, issue.identifier, second)
    assert state.running[issue.id].lifecycle_fence.opened_at == opened_at
    assert {:fenced, next} = LifecycleFence.reconcile_observed_state(state, issue)
    assert next.running[issue.id].lifecycle_fence.opened_at == opened_at
    assert next.running[issue.id].lifecycle_fence.pending_item_ids == MapSet.new([1, 2])
    state = put_in(state.running[issue.id].lifecycle_fence.authoritative_state, nil)
    assert {:fenced, first_observation} = LifecycleFence.reconcile_observed_state(state, issue)
    assert first_observation.running[issue.id].lifecycle_fence.opened_at == opened_at
  end

  test "a live fence expires an unreadable claim at two minutes and preserves newly protected or readable input" do
    {state, issue, item} = fenced_state(:working)
    state = put_in(state.running[issue.id].pid, self())
    {store, _} = AgentQueueStore.claim_next_deliverable(state.queue_store, issue.identifier)
    {store, held} = AgentQueueStore.enqueue(store, AgentQueue.operator_message(issue.identifier, "readable", listener_mode: :async))
    {store, fresh} = AgentQueueStore.enqueue(store, AgentQueue.operator_message(issue.identifier, "fresh"))
    opened_at = state.running[issue.id].lifecycle_fence.opened_at
    store = put_in(store.items[fresh.id].inserted_at, DateTime.add(opened_at, -1, :second))
    state = Enum.reduce([held, fresh], %{state | queue_store: store}, &LifecycleFence.protect_queued_item(&2, issue.identifier, &1))
    now = DateTime.add(opened_at, 120, :second)
    path = Aiur.TestSupport.tmp_root!("live-fence-held")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(path) end)
    assert :ok = AgentPubSub.subscribe_agent(issue.identifier)
    topic = "ticket.#{issue.identifier}.agent.lifecycle_fence_expired"

    assert LifecycleFenceExpiry.reconcile(state, DateTime.add(now, -1, :second)) == state
    next = LifecycleFenceExpiry.reconcile(state, now)
    refute LifecycleFence.protected_item?(next, item)
    assert LifecycleFence.protected_item?(next, held)
    assert LifecycleFence.protected_item?(next, fresh)
    assert AgentQueueStore.get(next.queue_store, item.id).status == :delivered
    assert LifecycleFenceExpiry.reconcile(next, now) == next
    assert {:reply, {:ok, %{messages: [%{id: id, text: "readable"}], remaining: 0}}, read} = HeldReads.handle_call(next, issue.identifier, 50, dir: path, repo_name: "expiry-test")
    assert id == held.id
    refute LifecycleFence.protected_item?(read, held)
    assert LifecycleFence.protected_item?(read, fresh)
    assert_received {:alert, %{name: ^topic, reason: reason, needs_attention: true}}
    assert reason =~ "#{item.id} (operator_message, unreadable_timeout)"
    refute_received {:alert, %{name: ^topic}}
  end

  test "an exited provider's stuck fence releases and restores its unacknowledged claim" do
    {state, issue, item} = fenced_state(:working)
    {pid, ref} = spawn_monitor(fn -> :ok end)
    receive_barrier({:DOWN, ^ref, :process, ^pid, :normal})
    state = put_in(state.running[issue.id].pid, pid)
    {store, _} = AgentQueueStore.claim_next_deliverable(state.queue_store, issue.identifier)
    state = %{state | queue_store: store}
    next = LifecycleFenceExpiry.reconcile(state, DateTime.add(state.running[issue.id].lifecycle_fence.opened_at, 120, :second))
    refute Map.has_key?(next.running[issue.id], :lifecycle_fence)
    assert AgentQueueStore.get(next.queue_store, item.id).status == :pending
  end

  test "a held message expires from the fence when the reader cannot persist its acknowledgement" do
    {state, issue, held} = fenced_state(:working, listener_mode: :async)
    state = put_in(state.running[issue.id].pid, self())
    root = Aiur.TestSupport.tmp_root!("fence-read-cursor")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    File.mkdir_p!(root)
    file = Path.join(root, "file")
    File.write!(file, "not a directory")
    assert :ok = AgentPubSub.subscribe_agent(issue.identifier)
    topic = "ticket.#{issue.identifier}.agent.lifecycle_fence_expired"

    assert {:reply, {:error, {:write_failed, _}}, failed} = HeldReads.handle_call(state, issue.identifier, 50, dir: file, repo_name: "expiry-test")
    opened_at = state.running[issue.id].lifecycle_fence.opened_at
    assert LifecycleFenceExpiry.reconcile(failed, DateTime.add(opened_at, 119, :second)) == failed
    now = DateTime.add(opened_at, 120, :second)
    expired = LifecycleFenceExpiry.reconcile(failed, now)
    refute LifecycleFence.handoff_blocked?(expired, issue)
    assert LifecycleFenceExpiry.reconcile(expired, now) == expired

    assert_received {:alert, %{name: ^topic, reason: reason, needs_attention: true}}
    assert reason =~ "#{held.id} (operator_message, read_cursor_unavailable)"
    refute_received {:alert, %{name: ^topic}}
    assert {:reply, {:ok, %{messages: [%{text: "fix the review"}], remaining: 0}}, _} = HeldReads.handle_call(expired, issue.identifier, 50, dir: root, repo_name: "expiry-test")
  end

  test "a held message releases the fence immediately when the worker has no read tool" do
    {state, issue, held} = fenced_state(:working, listener_mode: :mute)
    state = put_in(state.running[issue.id].pid, self())
    state = put_in(state.running[issue.id][:session_execution], %{pull_tool_installed: false})
    now = state.running[issue.id].lifecycle_fence.opened_at
    assert :ok = AgentPubSub.subscribe_agent(issue.identifier)
    topic = "ticket.#{issue.identifier}.agent.lifecycle_fence_expired"

    expired = LifecycleFenceExpiry.reconcile(state, now)
    refute LifecycleFence.handoff_blocked?(expired, issue)
    assert AgentQueueStore.list_pending(expired.queue_store, issue.identifier) == [held]
    assert LifecycleFenceExpiry.reconcile(expired, now) == expired
    assert_received {:alert, %{name: ^topic, reason: reason, needs_attention: true}}
    assert reason =~ "#{held.id} (operator_message, pull_tool_unavailable)"
    refute_received {:alert, %{name: ^topic}}
  end

  test "a restart-lost fenced entry is redispatched with its pending input first" do
    {state, issue, item} = fenced_state(:working)
    {store, claimed} = AgentQueueStore.claim_next_deliverable(state.queue_store, issue.identifier)
    assert claimed.id == item.id
    state = %{state | queue_store: store}
    opened_at = state.running[issue.id].lifecycle_fence.opened_at

    next = LifecycleFenceExpiry.reconcile(state, DateTime.add(opened_at, 120, :second))
    Process.cancel_timer(next.retry_attempts[issue.id].timer_ref)

    refute Map.has_key?(next.running, issue.id)
    assert next.retry_attempts[issue.id].identifier == issue.identifier
    {_, redispatched_input} = AgentQueueStore.claim_next_deliverable(next.queue_store, issue.identifier)
    assert redispatched_input.id == item.id
    assert redispatched_input.body == item.body
  end

  test "a staged fenced replacement is not retired as lost after the timeout" do
    {state, issue, _item} = fenced_state(:working)
    state = put_in(state.running[issue.id][:staged_at], DateTime.utc_now())
    opened_at = state.running[issue.id].lifecycle_fence.opened_at

    next = LifecycleFenceExpiry.reconcile(state, DateTime.add(opened_at, 120, :second))
    assert Map.has_key?(next.running[issue.id], :lifecycle_fence)
    refute Map.has_key?(next.retry_attempts, issue.id)
  end

  test "CLI agents, status and watch expose concrete pending IDs and their age" do
    {state, issue, item} = fenced_state(:completed)
    state = put_in(state.running[issue.id].pid, self())
    payload = StatusReport.snapshot_payload(state)
    [row] = StatusReport.agent_statuses(state)
    assert row.waiting.pending_item_ids == [item.id]
    assert row.waiting.age_ms >= 0
    fleet = {:ok, Map.put(payload, :statuses, [row]), %{status: :current, age_seconds: 0}}

    for command <- [&AgentControlCLI.agents/1, &AgentControlCLI.status/1, &AgentControlCLI.watch/1] do
      output = capture_io(fn -> command.(fleet_view: fleet, mode: :full) end)
      assert output =~ "pending_item_ids=[#{item.id}]"
      assert output =~ ~r/LifecycleFence · \d+s/
      assert output =~ issue.identifier
    end
  end

  test "CLI labels a fenced entry without a live worker as waiting on undeliverable input" do
    {state, _issue, item} = fenced_state(:working)
    row = hd(StatusReport.agent_statuses(state))

    assert row.waiting.reason == :undeliverable_input
    assert WaitingReason.render_wait(row) =~ "waiting: undeliverable input (1 items)"
    assert row.waiting.pending_item_ids == [item.id]
  end

  test "forced teardown restores unacknowledged live fenced claims for later rework" do
    for teardown <- [&AgentTeardown.deactivate_running_issue(&1, &2), &AgentTeardown.terminate_running_issue(&1, &2, false)] do
      {state, issue, item} = fenced_state(:working)
      {store, _} = AgentQueueStore.claim_next_deliverable(state.queue_store, issue.identifier)
      {:ok, pid} = Task.Supervisor.start_child(Aiur.TaskSupervisor, fn -> receive do: (:stop -> :ok) end)
      on_exit(fn -> if Process.alive?(pid), do: Process.exit(pid, :kill) end)
      ref = Process.monitor(pid)
      state = %{state | queue_store: store}
      state = put_in(state.running[issue.id].pid, pid)
      state = put_in(state.running[issue.id].ref, ref)
      opened_at = state.running[issue.id].lifecycle_fence.opened_at
      expired = LifecycleFenceExpiry.reconcile(state, DateTime.add(opened_at, 121, :second))
      refute LifecycleFence.protected_item?(expired, item)
      assert AgentQueueStore.get(expired.queue_store, item.id).status == :delivered
      next = teardown.(expired, issue.id)
      refute Process.alive?(pid)
      {_, retry} = AgentQueueStore.claim_next_deliverable(next.queue_store, issue.identifier)
      assert retry.id == item.id
      assert retry.body == item.body
    end
  end

  defp fenced_state(status, message_opts \\ []) do
    issue = %Issue{id: "expiry", identifier: "LF-EXPIRY", state: "rework", title: "Rework"}
    # Shaped like Launch output, which always carries :redispatch_safety (nil when unused).
    entry = %{pid: nil, ref: nil, identifier: issue.identifier, issue: issue, session_id: "session", started_at: DateTime.utc_now(), redispatch_safety: nil, control: %{status: status}}
    {store, item} = AgentQueueStore.enqueue(AgentQueueStore.new(), AgentQueue.operator_message(issue.identifier, "fix the review", message_opts))
    state = %State{queue_store: store, running: %{issue.id => entry}, claimed: MapSet.new([issue.id]), max_concurrent_agents: 2, effective_concurrent_agents: 2}
    {LifecycleFence.protect_queued_item(state, issue.identifier, item), issue, item}
  end

  test "abnormal worker exit restores fenced claims before scheduling rework retry" do
    {state, issue, item} = fenced_state(:working)
    ref = make_ref()
    state = put_in(state.running[issue.id].ref, ref)
    {store, _} = AgentQueueStore.claim_next_deliverable(state.queue_store, issue.identifier)
    state = %{state | queue_store: store}
    opened_at = state.running[issue.id].lifecycle_fence.opened_at
    expired = LifecycleFenceExpiry.reconcile(state, DateTime.add(opened_at, 120, :second))
    assert {:noreply, next} = RetryEngine.handle_agent_down(expired, ref, :killed)
    Process.cancel_timer(next.retry_attempts[issue.id].timer_ref)
    refute Map.has_key?(next.running, issue.id)
    assert next.retry_attempts[issue.id].identifier == issue.identifier
    {_, retry} = AgentQueueStore.claim_next_deliverable(next.queue_store, issue.identifier)
    assert retry.id == item.id
    assert retry.body == item.body
  end
end
