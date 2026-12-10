defmodule Aiur.BuildQueue.MarkerEvidenceTest do
  use ExUnit.Case, async: false
  import ExUnit.CaptureLog
  alias Aiur.BuildQueue.{OutcomeUnknown, PendingWrites, Server}
  alias Aiur.Config.Schema
  alias Aiur.Events.Exchange

  @empty %{queues: [], items: [], edges: [], intents: [], latches: []}

  defmodule Boundary do
    def load, do: {:ok, get(:document)}
    def save(document), do: Agent.update(__MODULE__, &%{&1 | document: document})
    def status(_ids), do: :unavailable
    def notify_demand(_ids), do: :ok
    def blocked_by(_id), do: {:ok, []}

    def open_issue_labels(_age) do
      block(:block_reads)
      get(:snapshot)
    end

    def ensure_labels(_labels) do
      block(:block_writes)
      :ok
    end

    def add_label(id, _label) do
      block(:block_writes)
      Agent.get_and_update(__MODULE__, &{&1.write_result, %{&1 | marked: &1.marked ++ [id]}})
    end

    def remove_label(_id, _label) do
      block(:block_writes)
      :ok
    end

    def get(key), do: Agent.get(__MODULE__, &Map.fetch!(&1, key))

    defp block(key) do
      if get(key) do
        receive do
          :release -> :ok
        after
          60_000 -> :ok
        end
      end
    end
  end

  setup do
    state = %{document: @empty, now: 1_000, snapshot: nil, write_result: :ok, marked: [], block_reads: false, block_writes: false}
    pid = start_supervised!(%{id: Boundary, start: {Agent, :start_link, [fn -> state end, [name: Boundary]]}})
    snapshot(%{"1" => [], "2" => []})
    {:ok, boundary: pid}
  end

  test "a deferred marker write that later succeeds keeps the member (#8814)" do
    pid = server(1)
    # The budget holds one write (the label setup), so the member's marker is deferred at T0.
    assert {:ok, {:marker_deferred, ["1"]}} = add("1")
    tick(1_000)
    snapshot(%{"1" => [], "2" => []})
    # Replay succeeds at T1, after the T0 + 1 s snapshot the same pass plans from.
    tick(60_000, keep_snapshot: true)
    reconcile(pid)

    assert Boundary.get(:marked) == ["1"]
    assert member?("1")
    assert %{state: :unknown, reason: :marker_pending} = projection(pid, "1")
  end

  test "removal needs two observations taken after the write, then leaves a trace (#8814)" do
    :ok = Exchange.subscribe("ticket.1.queue.attention.member_dequeued")
    pid = server(20)
    assert :ok = add("1")
    reconcile(pid)
    assert member?("1")

    tick(1_000)
    reconcile(pid)
    assert member?("1")
    assert %{reason: :marker_missing} = projection(pid, "1")
    # The same observation seen twice is still one observation.
    reconcile(pid)
    assert member?("1")

    tick(1_000)
    log = capture_log(fn -> reconcile(pid) end)
    refute member?("1")
    assert log =~ "Build queue member dequeued issue_id=1"
    assert log =~ "observed_at_ms="
    Exchange.bindings_for(self())
    assert_received {:event, %{topic: "ticket.1.queue.attention.member_dequeued"}}

    # Queuing it again resolves the attention.
    :ok = Exchange.subscribe("ticket.1.queue.attention.member_dequeued.resolved")
    assert :ok = add("1")
    reconcile(pid)
    Exchange.bindings_for(self())
    assert_received {:event, %{topic: "ticket.1.queue.attention.member_dequeued.resolved"}}
  end

  test "a write answers within a second while the tracker is stuck (#8814)", %{boundary: boundary} do
    pid = server(20)
    reconcile(pid)
    Agent.update(boundary, &%{&1 | block_reads: true, block_writes: true})

    assert {:ok, reply} = GenServer.call(pid, {:mutate, {:add, ["1"], [queue: "Q"]}}, 1_000)
    assert elem(reply, 0) in [:marker_deferred, :not_observed]
    assert member?("1")
    assert %{queues: [%{items: [item]}]} = GenServer.call(pid, :read_model, 1_000)
    assert %{action: :mark, age_ms: 0, attempts: 0} = item.pending_write

    # A second write does not queue behind the stuck one.
    assert {:ok, _} = GenServer.call(pid, {:mutate, {:add, ["2"], [queue: "Q"]}}, 1_000)

    Agent.update(boundary, &%{&1 | block_reads: false, block_writes: false})
    %{writer: %{in_flight: %{pid: task, ref: ref}}} = :sys.get_state(pid)
    monitor = Process.monitor(task)
    send(task, :release)
    assert_receive {:DOWN, ^monitor, :process, ^task, _}, 5_000
    assert :sys.get_state(pid).writer.in_flight == nil or :sys.get_state(pid).writer.in_flight.ref != ref
    reconcile(pid)
    assert PendingWrites.list(Boundary.get(:document)) == []
    assert Enum.sort(Enum.uniq(Boundary.get(:marked))) == ["1", "2"]
  end

  test "an add keeps other members' last state and rank, aged, until a newer snapshot (#8814)" do
    pid = server(20)
    assert :ok = add("1")
    tick(1_000, marked: ["1"])
    reconcile(pid)
    assert %{queues: [%{items: [before]}]} = GenServer.call(pid, :read_model)
    assert before.state != :unknown
    assert before.stale == nil

    tick(5_000, keep_snapshot: true)
    Agent.update(Boundary, &%{&1 | write_result: {:error, :offline}})
    assert {:error, {:marker_write_failed, _}} = add("2")
    reconcile(pid)

    assert %{queues: [%{items: [carried, added]}]} = GenServer.call(pid, :read_model)
    assert {carried.state, carried.rank, carried.downstream_open} == {before.state, before.rank, before.downstream_open}
    assert %{age_ms: 5_000, observed_at: %DateTime{}} = carried.stale
    assert added.number == 2
  end

  test "a stuck marker write alerts once, keeps retrying and resolves on success (#8814)" do
    :ok = Exchange.subscribe("ticket.1.queue.attention.marker_write_stuck")
    :ok = Exchange.subscribe("ticket.1.queue.attention.marker_write_stuck.resolved")
    pid = server(20)
    Agent.update(Boundary, &%{&1 | write_result: {:error, :offline}})
    assert {:error, {:marker_write_failed, _}} = add("1")

    for _ <- 1..6 do
      tick(20_000)
      reconcile(pid)
      assert member?("1")
    end

    Exchange.bindings_for(self())
    assert_received {:event, %{topic: "ticket.1.queue.attention.marker_write_stuck"} = alert}
    assert alert.queue == "Q"
    assert alert.last_error == ":offline"
    refute_received {:event, %{topic: "ticket.1.queue.attention.marker_write_stuck"}}
    attempts = length(Boundary.get(:marked))
    assert attempts >= 6

    Agent.update(Boundary, &%{&1 | write_result: :ok})
    tick(20_000)
    reconcile(pid)
    Exchange.bindings_for(self())
    assert_received {:event, %{topic: "ticket.1.queue.attention.marker_write_stuck.resolved"}}
    assert length(Boundary.get(:marked)) > attempts
    assert member?("1")
  end

  test "a marker write pending past ten minutes is stuck without a failed attempt" do
    write = %{issue_id: "1", action: :mark, since_ms: 1_000, attempts: 0, last_error: nil}
    refute PendingWrites.stuck?(write, 600_999)
    assert PendingWrites.stuck?(write, 601_000)
  end

  test "queuing a ticket again while its unmark runs writes the marker again", %{boundary: boundary} do
    pid = server(20)
    assert :ok = add("1")
    tick(1_000, marked: ["1"])
    reconcile(pid)
    Agent.update(boundary, &%{&1 | block_writes: true})
    assert {:ok, {:marker_deferred, ["1"]}} = GenServer.call(pid, {:mutate, {:remove, "1"}})

    # The listing still shows the marker the running unmark is about to remove.
    assert {:ok, {:marker_deferred, ["1"]}} = add("1")
    assert Enum.map(PendingWrites.list(Boundary.get(:document)), &{&1.action, &1.issue_id}) == [{:mark, "1"}]
    assert {:error, :write_in_flight} = GenServer.call(pid, {:recover, true})
  end

  test "queuing a ticket again right after clear writes the marker again" do
    pid = server(20)
    assert :ok = add("1")
    tick(1_000, marked: ["1"])
    reconcile(pid)
    assert :ok = GenServer.call(pid, {:mutate, {:clear, [remove_markers: true, yes: true]}})
    assert Boundary.get(:document).items == []

    writes = length(Boundary.get(:marked))
    assert :ok = add("1")
    assert length(Boundary.get(:marked)) == writes + 1
  end

  test "a detached write leaves the current listing readable", %{boundary: boundary} do
    pid = server(20)
    reconcile(pid)
    Agent.update(boundary, &%{&1 | block_writes: true})
    assert {:ok, {:marker_deferred, ["1"]}} = add("1")
    tick(0)
    reconcile(pid)
    state = :sys.get_state(pid)
    assert state.freshness == :fresh
    assert Map.has_key?(state.observations, "2")
  end

  test "a timed-out write says whether the store saved it" do
    server(20)
    command = {:mutate, {:add, ["1"], [queue: "Q"]}}
    assert OutcomeUnknown.reason(command, Boundary) == {:outcome_unknown, :not_saved}
    assert :ok = add("1")
    assert OutcomeUnknown.reason(command, Boundary) == {:outcome_unknown, :saved}
    assert OutcomeUnknown.reason({:mutate, {:remove, "1"}}, Boundary) == {:outcome_unknown, :not_saved}
    assert OutcomeUnknown.message(:saved) =~ "saved the change"
  end

  defp add(id), do: GenServer.call(Server, {:mutate, {:add, [id], [queue: "Q"]}})

  defp server(max_writes) do
    settings = %Schema{build_queue: %Schema.BuildQueue{enabled: true, max_writes_per_minute: max_writes}, tracker: %Schema.Tracker{}, polling: %Schema.Polling{}}
    owner = self()

    pid =
      start_supervised!(
        {Server,
         name: Server,
         settings: {:ok, settings},
         tracker: Boundary,
         store: Boundary,
         claim_probe: Boundary,
         clock: fn -> Boundary.get(:now) end,
         exchange: :absent_evidence_exchange,
         schedule: fn target, message, _ ->
           send(owner, {:scheduled, target, message})
           make_ref()
         end}
      )

    reconcile(pid)
    pid
  end

  defp reconcile(pid) do
    send(pid, :retry_writes)
    GenServer.call(pid, :status)
  end

  # Advances the clock and, unless kept, takes a new listing; members in `marked` carry the queue marker.
  defp tick(ms, opts \\ []) do
    Agent.update(Boundary, &%{&1 | now: &1.now + ms})

    unless opts[:keep_snapshot] do
      marked = Keyword.get(opts, :marked, [])
      snapshot(Map.new(["1", "2"], &{&1, if(&1 in marked, do: ["agent:queued"], else: [])}))
    end
  end

  defp snapshot(labels) do
    Agent.update(Boundary, &%{&1 | snapshot: {:ok, Map.new(labels, fn {id, row} -> {id, %{labels: row}} end), &1.now}})
  end

  defp member?(id), do: Enum.any?(Boundary.get(:document).items, &(&1.issue_id == id))

  defp projection(pid, id) do
    {:ok, %{projections: projections}} = GenServer.call(pid, :show)
    Enum.find(projections, &(&1.issue_id == id))
  end
end
