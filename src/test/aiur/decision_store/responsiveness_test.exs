Code.require_file("../../support/decision_store_case.ex", __DIR__)

defmodule Aiur.DecisionStore.ResponsivenessTest do
  use Aiur.DecisionStoreCase, async: false

  alias Aiur.{DecisionQuery, DecisionTicketKey}
  alias Aiur.DecisionStore.ReadModel
  alias Aiur.Orchestrator.{Dispatcher, DispatchPolicy, OverrideResume, State, TrackerTasks}

  test "dispatch checks blockers and schedules override discovery while DecisionStore is suspended" do
    store = Process.whereis(DecisionStore)
    :ok = :sys.suspend(store)

    try do
      probe =
        Task.async(fn ->
          state = %State{snapshot_key: self()}
          state = state |> Dispatcher.refresh_blocked_ticket_ids() |> OverrideResume.schedule([])
          running? = TrackerTasks.running?(state, :override_resumes)
          blocked? = DispatchPolicy.blocked_on_decision?(%Issue{identifier: "store-responsiveness-probe"}, state.blocked_ticket_ids)
          TrackerTasks.stop(state)
          {running?, blocked?}
        end)

      assert (Task.yield(probe, 500) || Task.shutdown(probe, :brutal_kill)) == {:ok, {true, false}}
    after
      :ok = :sys.resume(store)
    end
  end

  test "an unseen Commands query uses the last readable snapshot when its live store times out", %{dir: dir} do
    store = start_supervised_store!(dir)
    {:ok, %{decision: decision}} = request(store, %{"question" => "Keep this Command visible?", "blocking" => true})
    id = decision.decision_id
    :ok = :sys.suspend(store)

    try do
      assert {:ok, page} = DecisionQuery.list_scoped(%{"lifecycle" => "open"}, ["979"], store: store)
      assert [%{decision_id: ^id}] = page.decisions
      assert page.partial_results?
      assert page.partial_reason == :retained_store_stale
      assert %{stale: true, status: :partial} = page.health
      assert page.counts.total == nil

      assert {:ok, hidden} = DecisionQuery.list_scoped(%{"lifecycle" => "open"}, ["different-ticket"], store: store)
      assert hidden.decisions == []
      assert hidden.partial_results?
    after
      :ok = :sys.resume(store)
    end

    assert {:ok, %{health: %{status: :available}, partial_results?: false, decisions: [%{decision_id: ^id}]}} =
             DecisionQuery.list(%{"lifecycle" => "open"}, store: store)
  end

  test "a write publishes only its changed Command to the retained projection", %{dir: dir} do
    store = start_supervised_store!(dir)
    {:ok, %{decision: earlier}} = request(store, %{"question" => "Retain the earlier Command?", "blocking" => false})
    read_model = Aiur.DecisionStore.ReadModel

    :erlang.trace_pattern({:ets, :insert, 2}, true, [:local])
    :erlang.trace(store, true, [:call])

    try do
      {:ok, %{decision: written}} = request(store, %{"question" => "Publish the changed Command?", "blocking" => false})
      receive_barrier({:trace, ^store, :call, {:ets, :insert, [^read_model, rows]}})

      assert is_list(rows)
      assert [^written] = for({_key, %Decision{} = decision, _audit_key} <- rows, do: decision)

      :ok = :sys.suspend(store)

      try do
        assert {:ok, %{decisions: decisions, partial_reason: :retained_store_stale}} = DecisionQuery.list(%{}, store: store)
        assert MapSet.new(decisions, & &1.decision_id) == MapSet.new([earlier.decision_id, written.decision_id])
      after
        :ok = :sys.resume(store)
      end
    after
      :erlang.trace(store, false, [:call])
      :erlang.trace_pattern({:ets, :insert, 2}, false, [:local])
    end
  end

  test "dispatch reports unavailable after three read-model revisions change mid-read" do
    generation = make_ref()
    calls = :counters.new(1, [])

    source = fn ->
      :counters.add(calls, 1, 1)
      {generation, make_ref(), :writable}
    end

    assert ReadModel.current_decisions(source) == :unavailable
    assert :counters.get(calls, 1) == 6
  end

  test "a changed id missing from current clears the retained row without stopping the store", %{dir: dir} do
    store = start_supervised_store!(dir)
    {:ok, %{decision: decision}} = request(store, %{"question" => "Keep this row?", "blocking" => true})
    id = decision.decision_id
    [{{^store, :source}, ^store, generation, _revision, _health}] = :ets.lookup(ReadModel, {store, :source})
    row_key = {store, generation, id}
    assert [{^row_key, ^decision, _audit_key}] = :ets.lookup(ReadModel, row_key)

    :sys.replace_state(store, fn state ->
      state
      |> Map.update!(:current, &Map.delete(&1, id))
      |> ReadModel.note_change(id)
    end)

    assert DecisionStore.health(store) == :writable
    assert :ets.lookup(ReadModel, row_key) == []
    assert [{{^store, :blockers}, ^generation, {:ok, tickets}, by_ticket}] = :ets.lookup(ReadModel, {store, :blockers})
    assert tickets == MapSet.new()
    assert by_ticket == %{}
  end

  test "withdrawing a Command clears its ticket from the retained blocker projection", %{dir: dir} do
    store = start_supervised_store!(dir)
    {:ok, %{decision: decision}} = request(store, %{"question" => "Keep blocking this ticket?", "blocking" => true})
    id = decision.decision_id
    identifier = decision.ticket.identifier
    ticket_key = DecisionTicketKey.from_ticket(decision.ticket)

    assert [{{^store, :blockers}, generation, {:ok, tickets}, %{^identifier => [^id]}}] = :ets.lookup(ReadModel, {store, :blockers})
    assert tickets == MapSet.new([ticket_key])
    assert {:ok, %{decision: %{decision_status: :dismissed}}} = DecisionStore.dismiss(id, [actor: %{kind: :operator, id: "dashboard"}], store)

    assert [{{^store, :blockers}, ^generation, {:ok, tickets}, by_ticket}] = :ets.lookup(ReadModel, {store, :blockers})
    refute MapSet.member?(tickets, ticket_key)
    refute Map.has_key?(by_ticket, identifier)
  end

  test "journal repair removes the old generation's retained Command rows", %{dir: dir} do
    store = start_supervised_store!(dir)
    {:ok, %{decision: decision}} = request(store, %{"question" => "Survive the generation swap?", "blocking" => true})
    id = decision.decision_id
    [{{^store, :source}, ^store, old, _revision, _health}] = :ets.lookup(ReadModel, {store, :source})
    assert [{{^store, ^old, ^id}, ^decision, _audit_key}] = :ets.lookup(ReadModel, {store, old, id})

    File.write!(Path.join(dir, "decisions.ndjson"), "not-json\n", [:append])
    assert {:ok, %{health: :writable, quarantined: [%{reason: :invalid_json}]}} = DecisionStore.repair_journal(store)

    assert [{{^store, :source}, ^store, new, _revision, _health}] = :ets.lookup(ReadModel, {store, :source})
    refute old == new
    assert [{{^store, ^new, ^id}, ^decision, _audit_key}] = :ets.lookup(ReadModel, {store, new, id})
    assert :ets.match_object(ReadModel, {{store, old, :_}, :_, :_}) == []
  end

  test "a journal rewrite leaves reads responsive and rejects a retry until the replay is installed", %{dir: dir} do
    store = start_supervised_store!(dir)
    {:ok, %{decision: decision}} = request(store, %{"question" => "Survive the repair?", "blocking" => true})
    {repair, writer} = pause_rewrite(store, dir)

    try do
      refute writer == store
      assert {:ok, %{decisions: [^decision]}} = DecisionQuery.list(%{"lifecycle" => "open"}, store: store)
      assert {:error, :already_running} = GenServer.call(store, :repair_journal, 500)
      assert {:error, {:store_unavailable, _health}} = request(store, %{"question" => "Race the repair?", "blocking" => true})
    after
      send(writer, :finish_rewrite)
    end

    assert {:ok, %{health: :writable, quarantined: [%{reason: :invalid_json}]}} = Task.await(repair, 4_000)
    assert {:ok, %{decision: _after_repair}} = request(store, %{"question" => "Accept writes again?", "blocking" => true})
    assert {:ok, ^decision} = DecisionStore.get(decision.decision_id, store)
  end

  test "repair applies deferred transport receipts before later mailbox calls", %{dir: dir} do
    owner = self()

    store =
      start_supervised_store!(dir,
        dispatcher: fn _decision, opts ->
          send(owner, {:attempt, opts[:attempt_id]})
          {:ok, %{status: :accepted, item: %{id: 91}}}
        end,
        dispatch_delay_ms: 0,
        reconcile_delay_ms: 600_000
      )

    {:ok, %{decision: decision}} = request(store, answerable_request("ordered-repair"))
    payload = %{"idempotency_key" => "ordered-repair", "expected_version" => 1, "option_id" => "ship"}
    assert {:ok, %{action: action}} = answer(store, decision.decision_id, payload)
    assert_receive {:attempt, attempt_id}, 2_000
    _queued = wait_for_decision(store, decision.decision_id, &(&1.delivery_status == :queued))
    item = correlated_queue_item(decision, action, attempt_id, 91)
    assert {:ok, :accepted} = DecisionStore.record_delivery(item, store)

    {repair, writer} = pause_rewrite(store, dir)
    refute writer == store
    monitor = Process.monitor(writer)
    :ok = DecisionStore.record_transport_async(:restored, item, nil, store)
    :ok = :sys.suspend(store)

    response =
      try do
        send(writer, :finish_rewrite)
        assert_receive {:DOWN, ^monitor, :process, ^writer, :normal}, 2_000
        :gen_server.send_request(store, {:transport_transition, :delivered, item, nil})
      after
        :ok = :sys.resume(store)
      end

    assert {:ok, %{health: :writable}} = Task.await(repair, 4_000)
    assert {:reply, {:ok, :accepted}} = :gen_server.wait_response(response, 2_000)
    assert {:ok, %{delivery_status: :delivered}} = DecisionStore.get(decision.decision_id, store)
  end

  defp pause_rewrite(store, dir) do
    journal = Path.join(dir, "decisions.ndjson")
    File.write!(journal, "not-json\n", [:append])
    owner = self()

    Application.put_env(:aiur, :atomic_write_fault_fun, fn
      ^journal ->
        send(owner, {:rewriting, self()})

        receive do
          :finish_rewrite -> :ok
        after
          4_000 -> {:error, :test_rewrite_deadline}
        end

      _other ->
        :ok
    end)

    on_exit(fn -> Application.delete_env(:aiur, :atomic_write_fault_fun) end)
    repair = Task.async(fn -> DecisionStore.repair_journal(store) end)

    assert_receive {:rewriting, writer}, 2_000

    {repair, writer}
  end
end
