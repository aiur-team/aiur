defmodule Aiur.BuildQueue.CompetingWritersTest do
  @moduledoc "Integration coverage for queue and tracker writers racing over ticket state."
  use ExUnit.Case, async: false
  alias Aiur.BuildQueue.{Bookkeeping, Hints, Model, Server}
  alias Aiur.Config.Schema
  alias Aiur.Events.Exchange

  defmodule Boundary do
    def open_issue_labels(_age) do
      Agent.get_and_update(__MODULE__, fn s ->
        labels = if s.observation_calls == 0, do: Map.get(s, :observation_labels, s.labels), else: s.labels
        result = observation_result(s, labels)
        {result, %{s | observation_calls: s.observation_calls + 1}}
      end)
    end

    defp observation_result(state, labels) do
      if Map.get(state, :observation_unavailable?, false), do: {:error, :offline}, else: {:ok, Map.new(labels, fn {id, issue_labels} -> {id, %{labels: issue_labels}} end), state.now}
    end

    def issue_closure(id, _age) do
      Agent.get(__MODULE__, fn s ->
        if id in Map.get(s, :closed_ids, []), do: {:ok, %{open?: false, state_reason: "completed"}}, else: {:ok, %{open?: true, state_reason: nil}}
      end)
    end

    def load, do: Agent.get(__MODULE__, &{:ok, &1.document})
    def status(ids), do: Map.new(ids, &{&1, :unclaimed})
    def blocked_by(_id), do: {:ok, []}
    def notify_demand(_ids), do: :ok

    def save(document) do
      Agent.get_and_update(__MODULE__, fn s ->
        if s.save_error, do: {{:error, s.save_error}, s}, else: {:ok, %{s | document: document}}
      end)
    end

    def update_issue_state(id, "todo", expected_state: :none) do
      Agent.get_and_update(__MODULE__, fn s ->
        result = Map.get(s, :write_result, :ok)
        labels = if result == :ok, do: Map.update!(s.labels, id, &Enum.uniq(&1 ++ ["agent:todo"])), else: s.labels
        {result, %{s | calls: s.calls ++ [{:promote, id}], labels: labels}}
      end)
    end

    def update_issue_state(id, "unlabelled", expected_state: "todo"), do: remove_label(id, "agent:todo")

    def add_label(id, label) do
      Agent.update(__MODULE__, &%{&1 | labels: Map.update!(&1.labels, id, fn labels -> Enum.uniq(labels ++ [label]) end)})
    end

    def ensure_labels(_labels), do: :ok

    def remove_label(id, label) do
      Agent.update(__MODULE__, &%{&1 | calls: &1.calls ++ [{:remove_label, id, label}], labels: Map.update(&1.labels, id, [], fn labels -> List.delete(labels, label) end)})
    end
  end

  setup do
    queue = %Model.Queue{id: "q", name: "Q", kind: :list, root: nil, held: false, generation: 0, created_at: ~U[2026-10-08 00:00:00Z]}
    items = for id <- ["1", "2"], do: %Model.Item{issue_id: id, queue_id: "q", position: 0, hold: nil, override: nil, promoted_at: nil, added_at: queue.created_at}
    document = %{queues: [queue], items: items, edges: [%Model.Edge{prerequisite: "1", dependent: "2", source: :native}], intents: [], latches: []}

    pid =
      start_supervised!(
        {Agent,
         fn ->
           %{
             document: document,
             now: 1_000,
             labels: %{"1" => ["agent:queued"], "2" => ["agent:queued"]},
             calls: [],
             save_error: nil,
             closed_ids: [],
             observation_labels: %{"1" => ["agent:queued"], "2" => ["agent:queued"]},
             observation_calls: 0
           }
         end}
      )

    Process.register(pid, Boundary)
    :ok
  end

  test "AC7: external todo removal survives five reconciles until item release" do
    :ok = Exchange.subscribe("ticket.1.queue.released")
    pid = server()
    reconcile(pid)
    assert calls() == [{:promote, "1"}]
    labels("1", ["agent:queued"])
    for _ <- 1..5, do: reconcile(pid)
    assert item("1").hold == :external
    assert Hints.held?("1")
    assert calls() == [{:promote, "1"}]
    assert :ok = Aiur.BuildQueue.release("1", pid)
    Exchange.bindings_for(self())
    assert_received {:event, %{"ticket" => "1", "queue_id" => "q", "cause" => "operator", topic: "ticket.1.queue.released"}}
    reconcile(pid)
    assert item("1").hold == nil
    assert calls() == [{:promote, "1"}, {:promote, "1"}]
  end

  test "manual todo on a waiting item persists override without withdrawing" do
    labels("2", ~w(agent:queued agent:todo))
    intent = %Model.Intent{id: "queue-add-marker", issue_id: "2", action: :mark, target_labels: ~w(agent:queued), recorded_at_ms: 999, preexisting_todo?: false, outcome: :ok}
    change_document(&%{&1 | intents: [intent]})
    pid = server()
    reconcile(pid)
    assert item("2").override == :manual_promotion
    labels("2", ["agent:queued"])
    for _ <- 1..5, do: reconcile(pid)
    assert {projection(pid, "2").state, projection(pid, "2").reason} == {:held, :parked_marker}
    assert calls() == [{:promote, "1"}]
    assert :ok = Aiur.BuildQueue.release("2", pid)
    reconcile(pid)
    assert projection(pid, "2").state == :waiting
    assert item("2").override == nil
  end

  test "queue add with after withdraws pre-existing todo from an unclaimed list item with unmet prerequisites" do
    change_document(fn document -> %{document | items: Enum.reject(document.items, &(&1.issue_id == "2")), edges: [], intents: []} end)
    labels("2", ["agent:todo"])
    pid = server()
    reconcile(pid)

    assert :ok = GenServer.call(pid, {:mutate, {:add, ["2"], [queue: "Q", after: "1"]}})
    assert Enum.any?(document().intents, &(&1.issue_id == "2" and &1.action == :mark and "agent:todo" in &1.target_labels))
    reconcile(pid)
    reconcile(pid)

    assert labels_for("2") == ["agent:queued"]
    assert {:remove_label, "2", "agent:todo"} in calls()
    assert projection(pid, "2").state == :waiting

    labels("2", ~w(agent:queued agent:todo))
    reconcile(pid)

    assert labels_for("2") == ~w(agent:queued agent:todo)
    assert projection(pid, "2").state == :overridden
  end

  test "after add withdraws a todo missed by the queue observation, then promotes after prerequisite completion" do
    change_document(fn document -> %{document | items: Enum.reject(document.items, &(&1.issue_id == "2")), edges: [], intents: []} end)
    labels("2", ["agent:todo"])
    Agent.update(Boundary, &Map.put(&1, :observation_labels, %{"1" => ["agent:queued"]}))
    pid = server()
    reconcile(pid)
    Agent.update(Boundary, &Map.put(&1, :observation_calls, 0))

    assert :ok = GenServer.call(pid, {:mutate, {:add, ["2"], [queue: "Q", after: "1"]}})
    mark = Enum.find(document().intents, &(&1.issue_id == "2" and &1.action == :mark))
    assert mark.target_labels == ["agent:queued"]
    assert mark.preexisting_todo?
    reconcile(pid)
    reconcile(pid)

    assert labels_for("2") == ["agent:queued"]
    assert {:remove_label, "2", "agent:todo"} in calls()
    assert projection(pid, "2").state == :waiting

    Agent.update(Boundary, fn state -> %{state | closed_ids: ["1"], labels: Map.delete(state.labels, "1")} end)
    reconcile(pid)
    for _ <- 1..5, do: reconcile(pid)

    assert labels_for("2") == ~w(agent:queued agent:todo)
    assert {:promote, "2"} in calls()
    assert projection(pid, "2").state == :promoted
  end

  test "marker removal dequeues item and drops edges before replanning its dependent" do
    pid = server()
    reconcile(pid)
    labels("1", ["agent:todo"])
    reconcile(pid)
    assert Enum.map(document().items, & &1.issue_id) == ["1", "2"]
    Agent.update(Boundary, &%{&1 | now: &1.now + 1_000})
    reconcile(pid)
    assert Enum.map(document().items, & &1.issue_id) == ["2"]
    assert document().edges == []
    token = :sys.get_state(pid).pending
    assert is_reference(token)
    assert_received {:scheduled, ^pid, {:reconcile, ^token}}
    send(pid, {:reconcile, token})
    GenServer.call(pid, :show)
    assert projection(pid, "2").verdict == :ready
    assert calls() == [{:promote, "1"}, {:promote, "2"}]
    assert Hints.sort_key("1") == {0, 0}
  end

  test "a successful matching intent explains own promotion for two reconciles" do
    intent = %Model.Intent{id: "done", issue_id: "2", action: :promote, target_labels: ~w(agent:todo agent:queued), recorded_at_ms: 1_000, outcome: :ok}
    # Keep readiness stable while testing promotion evidence expiry.
    change_document(&%{&1 | intents: [intent], edges: []})
    labels("2", ~w(agent:queued agent:todo))
    pid = server()
    reconcile(pid)
    assert projection(pid, "2").state == :promoted
    reconcile(pid)
    assert projection(pid, "2").state == :promoted
    reconcile(pid)
    assert projection(pid, "2").state == :overridden
    assert item("2").override == :manual_promotion
  end

  test "a pending matching intent resolved at boot keeps own promotion provenance" do
    intent = %Model.Intent{id: "pending", issue_id: "2", action: :promote, target_labels: ~w(agent:todo agent:queued), recorded_at_ms: 1_000, outcome: nil}
    change_document(&%{&1 | intents: [intent], edges: []})
    labels("2", ~w(agent:queued agent:todo))
    pid = server()
    for _ <- 1..3, do: reconcile(pid)
    assert projection(pid, "2").state == :promoted
    assert item("2").override == nil
    assert hd(document().intents).outcome == :ok
  end

  test "restart does not restore provenance a release cleared after an older successful intent" do
    intent = %Model.Intent{id: "old", issue_id: "1", action: :promote, target_labels: ~w(agent:todo agent:queued), recorded_at_ms: 500, outcome: :ok}
    change_document(&%{&1 | intents: [intent]})
    pid = server()
    reconcile(pid)
    assert item("1").hold == nil
    assert item("1").promoted_at != nil
    assert calls() == [{:promote, "1"}]
  end

  test "queue release clears queue/operator holds and adopts existing manual todo" do
    change_document(fn d -> %{d | queues: Enum.map(d.queues, &%{&1 | held: true}), items: Enum.map(d.items, &%{&1 | hold: :operator})} end)
    labels("1", ~w(agent:queued agent:todo))
    pid = server()
    reconcile(pid)
    assert item("1").override == :manual_promotion
    assert :ok = Aiur.BuildQueue.release("q", pid)
    reconcile(pid)
    assert Enum.all?(document().items, &(&1.hold == nil and &1.override == nil))
    assert hd(document().queues).held == false
    assert projection(pid, "1").state == :promoted
    refute Hints.held?("1")
    assert calls() == []
  end

  test "queue release clears its hold and reports members without observations" do
    change_document(fn document -> %{document | queues: Enum.map(document.queues, &%{&1 | held: true})} end)
    Agent.update(Boundary, &Map.put(&1, :observation_unavailable?, true))
    pid = server()

    assert {:ok, ["1", "2"]} = Aiur.BuildQueue.release("q", pid)
    assert hd(document().queues).held == false
    assert item("1").hold == nil
    assert item("2").hold == nil
  end

  test "bookkeeping reports only the set members missing from a partial snapshot" do
    document = %{document() | queues: Enum.map(document().queues, &%{&1 | held: true})}
    observation = %Model.Observation{issue_id: "1", open?: true, labels: ["agent:todo"], state_reason: nil, pr: nil, observed_at_ms: 1_000}

    assert {:ok, released, ["2"]} = Bookkeeping.release(document, "q", %{"1" => observation}, 1_000, "agent:todo")
    assert hd(released.queues).held == false
  end

  test "releasing an unobserved closed member succeeds as a no-op with a notice" do
    Agent.update(Boundary, &Map.put(&1, :observation_unavailable?, true))
    pid = server()

    assert {:ok, ["2"]} = Aiur.BuildQueue.release("2", pid)
    assert item("2").hold == nil
  end

  test "failed bookkeeping save stops batch without changing durable state" do
    labels("1", [])
    labels("2", ~w(agent:queued agent:todo))
    Agent.update(Boundary, &%{&1 | save_error: :disk_full})
    pid = server()
    reconcile(pid)
    assert GenServer.call(pid, :status) == :store_unavailable
    assert Enum.map(document().items, & &1.issue_id) == ["1", "2"]
    assert item("2").override == nil
    assert calls() == []
  end

  test "an earlier promotion budget pause cannot discard a later manual override" do
    labels("2", ~w(agent:queued agent:todo))
    Agent.update(Boundary, &Map.put(&1, :write_result, {:error, {:github, :local_hold, %{}}}))
    pid = server()
    reconcile(pid)
    assert GenServer.call(pid, :status) == :writes_paused
    assert item("2").override == :manual_promotion
    labels("2", ["agent:queued"])
    reconcile(pid)
    assert {projection(pid, "2").state, projection(pid, "2").reason} == {:held, :parked_marker}
  end

  test "release reports unknown, unavailable and persistence errors" do
    pid = server()
    reconcile(pid)
    assert Aiur.BuildQueue.release("missing", pid) == {:error, :not_found}
    Agent.update(Boundary, &%{&1 | labels: %{}})
    assert Aiur.BuildQueue.release("1", pid) == {:ok, ["1"]}
    labels("1", ["agent:queued"])
    Agent.update(Boundary, &%{&1 | save_error: :disk_full})
    assert Aiur.BuildQueue.release("1", pid) == {:error, :disk_full}
    assert Aiur.BuildQueue.release("1", pid) == {:error, :store_unavailable}
    stop_supervised!(Server)
    assert Aiur.BuildQueue.release("1", pid) == {:error, :disabled}
  end

  defp server do
    owner = self()
    settings = %Schema{build_queue: %Schema.BuildQueue{enabled: true}, tracker: %Schema.Tracker{}, polling: %Schema.Polling{}}

    start_supervised!(
      {Server,
       name: nil,
       settings: {:ok, settings},
       tracker: Boundary,
       store: Boundary,
       claim_probe: Boundary,
       exchange: :absent_competing_exchange,
       clock: fn -> Agent.get(Boundary, & &1.now) end,
       schedule: fn pid, message, _ -> send(owner, {:scheduled, pid, message}) end}
    )
  end

  defp reconcile(pid) do
    Agent.update(Boundary, &%{&1 | now: &1.now + 1_000})
    :ok = GenServer.call(pid, :reconcile_now)
    send(pid, {:reconcile, :sys.get_state(pid).pending})
    GenServer.call(pid, :show)
  end

  defp projection(pid, id) do
    {:ok, %{projections: projections}} = GenServer.call(pid, :show)
    Enum.find(projections, &(&1.issue_id == id))
  end

  defp labels(id, labels), do: Agent.update(Boundary, &%{&1 | labels: Map.put(&1.labels, id, labels)})
  defp labels_for(id), do: Agent.get(Boundary, &Map.fetch!(&1.labels, id))
  defp change_document(fun), do: Agent.update(Boundary, &%{&1 | document: fun.(&1.document)})
  defp document, do: Agent.get(Boundary, & &1.document)
  defp item(id), do: Enum.find(document().items, &(&1.issue_id == id))
  defp calls, do: Agent.get(Boundary, & &1.calls)
end
