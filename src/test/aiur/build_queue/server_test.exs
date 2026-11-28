defmodule Aiur.BuildQueue.ServerTest do
  # This file exercises server reconciliation, writes, and lifecycle in one fixture boundary.
  use Aiur.TestSupport
  import Aiur.TestSupport, only: [receive_barrier: 1]
  alias Aiur.BuildQueue.{Attention, Hints, Model, Server, Store}
  alias Aiur.Config.Schema
  alias Aiur.Events.Exchange
  alias Aiur.GitHub.{Issues, OpenIssueSnapshot}
  alias Aiur.Orchestrator.{Dispatcher, State, TrackerTasks}
  alias Aiur.Workflow

  defmodule SlowRead do
    use GenServer
    def start_link(owner), do: GenServer.start_link(__MODULE__, owner)
    def init(owner), do: {:ok, owner}

    def handle_call(:read_model, _from, owner) do
      send(owner, :read_started)

      receive do
        :release -> {:reply, %{status: :running}, owner}
      end
    end
  end

  defmodule AttentionSink do
    def emit_system(topic, _opts) do
      send(Application.fetch_env!(:aiur, :busy_attention_test_pid), {:attention, topic})
      :ok
    end
  end

  defp await_message_queue(pid, expected, deadline) do
    expired? = System.monotonic_time(:millisecond) >= deadline

    case Process.info(pid, :message_queue_len) do
      {:message_queue_len, ^expected} ->
        :ok

      _ when expired? ->
        flunk("server mailbox did not reach #{expected} messages")

      _ ->
        receive do
        after
          10 -> await_message_queue(pid, expected, deadline)
        end
    end
  end

  defmodule Boundary do
    alias Aiur.GitHub.Tracker

    def open_issue_labels(age) do
      case Agent.get(__MODULE__, & &1.snapshot) do
        :github -> Tracker.open_issue_labels(age)
        snapshot -> snapshot
      end
    end

    def load, do: Agent.get(__MODULE__, & &1.document)
    def status(_ids), do: :unavailable
    def blocked_by(_id), do: {:ok, []}
    def save(document), do: Agent.update(__MODULE__, &%{&1 | document: {:ok, document}})
    def update_issue_state(id, "todo", expected_state: :none), do: call({:promote, id})
    def notify_demand(ids), do: call({:demand, ids})
    def ensure_labels(labels), do: call({:ensure, labels})
    def add_label(id, label), do: call({:mark, id, label})
    def remove_label(id, label), do: call({:unmark, id, label})

    defp call(call) do
      Agent.get_and_update(__MODULE__, fn state -> {state.result, %{state | calls: state.calls ++ [{call, state.document}]}} end)
    end
  end

  defmodule BlockingHydrationTracker do
    def open_issue_labels(age), do: Boundary.open_issue_labels(age)
    def cached_blocked_by(_issue), do: {:error, :cache_miss}

    def hydrate_blocked_by(_issue) do
      send(Process.whereis(__MODULE__), {:hydration_started, self()})

      receive do
        :release_hydration -> {:error, {:github, :local_hold, :test_hold}}
      end
    end
  end

  setup do
    pid = start_supervised!({Agent, fn -> %{calls: [], result: :ok, now: 1_000, snapshot: :none, document: {:ok, %{queues: [], items: [], edges: [], intents: [], latches: []}}} end})
    Process.register(pid, Boundary)
    :ok
  end

  test "unsupported tracker has no table or timers" do
    update(:snapshot, {:error, :unsupported})
    pid = server()
    assert GenServer.call(pid, :status) == :unsupported_tracker
    assert :ets.whereis(Hints.table_name()) == :undefined
    assert :ok = GenServer.call(pid, :reconcile_now)
    refute_received {:scheduled, ^pid, _, _}
  end

  test "server answers while a cache-miss blocker hydration is blocked" do
    Process.register(self(), BlockingHydrationTracker)
    assert Process.whereis(BlockingHydrationTracker) == self()

    fixture()
    snapshot(["1", "2", "3"])
    pid = server(tracker: BlockingHydrationTracker)
    boot(pid)
    assert :sys.get_state(pid).tracker == BlockingHydrationTracker
    assert :sys.get_state(pid).native_blockers == %{"1" => {:unknown, :blockers_not_observed}, "2" => {:unknown, :blockers_not_observed}, "3" => {:unknown, :blockers_not_observed}}
    cap = settings(true).tracker.github.max_inflight_per_endpoint
    assert MapSet.size(:sys.get_state(pid).blocker_refreshes.in_flight) == cap

    assert_receive {:hydration_started, first_hydration}, 500
    assert_receive {:hydration_started, second_hydration}, 500
    refute_receive {:hydration_started, _}, 20

    try do
      assert GenServer.call(pid, :status, 100) == :running
      assert {:ok, %{reconciles: 1}} = GenServer.call(pid, :show, 100)
    after
      send(first_hydration, :release_hydration)
      send(second_hydration, :release_hydration)
    end
  end

  test "read model timeout with no prior read reports the timeout, not an unavailable store" do
    pid = start_supervised!({SlowRead, self()})
    assert %{status: :read_timeout, queues: []} = Aiur.BuildQueue.show(pid)
    assert_received :read_started
    send(pid, :release)
  end

  test "optimistic attention resolve waits for a busy queue server and clears the latch once" do
    root = Aiur.TestSupport.tmp_root!("busy-optimistic-attention")
    previous_root = Application.fetch_env!(:aiur, :decision_state_dir)
    previous_signal = Application.fetch_env!(:aiur, :signal)
    previous_pid = Application.fetch_env(:aiur, :busy_attention_test_pid)
    Application.put_env(:aiur, :decision_state_dir, root)
    Application.put_env(:aiur, :busy_attention_test_pid, self())
    Application.put_env(:aiur, :signal, alert_sink: AttentionSink)

    on_exit(fn ->
      Application.put_env(:aiur, :decision_state_dir, previous_root)
      Application.put_env(:aiur, :signal, previous_signal)

      case previous_pid do
        {:ok, pid} -> Application.put_env(:aiur, :busy_attention_test_pid, pid)
        :error -> Application.delete_env(:aiur, :busy_attention_test_pid)
      end

      Aiur.TestCleanup.rm_rf!(root)
    end)

    payload = %{blocker: "10", cause: :agent_error, action: :parked}
    assert :ok = Attention.open(:optimistic_blocker_failed, "11", payload)
    assert_received {:attention, "ticket.11.queue.attention.optimistic_blocker_failed"}

    pid = server(name: Aiur.Project.via(Server), store: Store)
    assert :ok = :sys.suspend(pid)

    task = Task.async(fn -> Aiur.BuildQueue.optimistic_attention(:resolve, "11", %{}) end)
    await_message_queue(pid, 1, System.monotonic_time(:millisecond) + 1_000)
    refute Task.yield(task, 5_100)

    assert :ok = :sys.resume(pid)
    assert Task.await(task) == :ok
    assert_received {:attention, "ticket.11.queue.attention.optimistic_blocker_failed.resolved"}
    refute_received {:attention, "ticket.11.queue.attention.optimistic_blocker_failed.resolved"}
    assert {:ok, %{latches: []}} = Store.load()
  end

  test "a timed-out read keeps the last served queues, stale and aged (#5818)" do
    fixture()
    snapshot(["1", "2", "3"])
    pid = server()
    boot(pid)
    good = Aiur.BuildQueue.show(pid)
    assert [%{queue_id: "q"}] = good.queues
    assert good.sources["tracker_observation"].freshness == :current

    :ok = :sys.suspend(pid)
    before = System.system_time(:millisecond)
    carried = Aiur.BuildQueue.show(pid)
    :ok = :sys.resume(pid)

    assert carried.status == :running
    assert carried.queues == good.queues
    assert carried.snapshot.captured_at == good.snapshot.captured_at
    assert carried.snapshot.carried_age_ms >= before - DateTime.to_unix(good.snapshot.captured_at, :millisecond)
    tracker = carried.sources["tracker_observation"]
    assert tracker.freshness == :stale
    assert tracker.reasons == [:read_timeout]
    assert tracker.age_ms >= before - DateTime.to_unix(tracker.observed_at, :millisecond)
  end

  test "disabled server remains inert" do
    pid = server(settings: {:ok, settings(false)})
    assert GenServer.call(pid, :status) == :disabled
    assert :ets.whereis(Hints.table_name()) == :undefined
    refute_received {:scheduled, ^pid, _, _}
  end

  test "store failure leaves neutral protected hints and no timers" do
    update(:document, {:error, :corrupt})
    pid = server()
    assert GenServer.call(pid, :status) == :store_unavailable
    assert :ets.info(Hints.table_name(), :owner) == pid
    assert :ets.info(Hints.table_name(), :protection) == :protected
    assert Hints.sort_key("1") == {0, 0}
    refute Hints.held?("1")
    refute_received {:scheduled, ^pid, _, _}
  end

  test "two real open-issue signals coalesce into one reconciliation" do
    pid = server()
    boot(pid)
    assert :ok = Phoenix.PubSub.subscribe(Aiur.PubSub, "build_queue:changed")
    Phoenix.PubSub.broadcast(Aiur.PubSub, "tracker:open_issues", {:open_issues_recorded, 1})
    {^pid, message, 2_000} = scheduled()
    send(pid, {:open_issues_recorded, 2})
    GenServer.call(pid, :status)
    refute_received {:scheduled, ^pid, {:reconcile, _}, _}
    send(pid, message)
    assert {:ok, %{reconciles: 2}} = GenServer.call(pid, :show)
    assert_received {:build_queue_changed, :running}
  end

  test "paused open listing lets AC12 add ordered queue items before resume" do
    update(:document, {:ok, %{queues: [], items: [], edges: [], intents: [], latches: []}})

    Aiur.TestSupport.write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo",
      tracker_active_states: ["todo", "in-progress", "rework", "merging"],
      tracker_label_prefix: "agent"
    )

    OpenIssueSnapshot.reset()
    on_exit(fn -> OpenIssueSnapshot.reset() end)
    previous_token = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "test-gh-token")
    on_exit(fn -> Aiur.TestSupport.restore_env("GITHUB_TOKEN", previous_token) end)

    request_fun = fn request ->
      body =
        if String.contains?(request.url, "state=open") do
          [github_issue(2897), github_issue(2898)]
        else
          number = request.url |> String.split("/") |> List.last() |> String.to_integer()
          github_issue(number)
        end

      {:ok, %{status: 200, headers: [{"etag", "paused-list"}], body: body}}
    end

    pending = Dispatcher.start_candidate_poll(%State{globally_paused: true, poll_interval_ms: 1_000}, &Issues.fetch_candidate_issues_conditional(&1, request_fun: request_fun))
    [{ref, %{task: task}}] = Enum.to_list(pending.tracker_tasks)
    result = Task.await(task, 5_000)
    assert {:handled, observed} = TrackerTasks.result(pending, ref, result)
    assert observed.globally_paused
    assert observed.running == %{}
    assert {:ok, labels, _} = OpenIssueSnapshot.fetch_labels("owner", "repo", 60_000)
    assert Map.keys(labels) |> Enum.sort() == ["2897", "2898"]
    update(:snapshot, :github)
    assert {:ok, ^labels, _} = Boundary.open_issue_labels(60_000)

    pid = server(name: Server, clock: fn -> System.system_time(:millisecond) end)
    boot(pid)
    assert :sys.get_state(pid).phase == :ready

    assert :ok = Aiur.BuildQueue.add(["2897"], "e2e")
    assert :ok = Aiur.BuildQueue.add(["2898"], "e2e", after: "2897")
    assert {:ok, labels, _observed_at} = Boundary.open_issue_labels(60_000)
    assert Map.keys(labels) |> Enum.sort() == ["2897", "2898"]

    stored = Agent.get(Boundary, & &1.document) |> elem(1)
    assert Enum.map(stored.items, & &1.issue_id) == ["2897", "2898"]
    assert stored.edges == [%Model.Edge{prerequisite: "2897", dependent: "2898", source: :list}]
    refute Enum.any?(Agent.get(Boundary, & &1.calls), &match?({{:promote, _}, _}, &1))
  end

  defp github_issue(number) do
    %{"number" => number, "title" => "Queue test issue", "labels" => [], "updated_at" => "2026-10-09T00:00:00Z"}
  end

  test "Exchange bindings schedule every required topic" do
    exchange = start_supervised!({Exchange, name: nil})
    pid = server(exchange: exchange)
    boot(pid)

    for topic <- ["ticket.7.pr.merged", "ticket.7.issue.label.added.agent.todo", "ticket.7.agent.attention.error-store", "ticket.7.dependency.merged_blocker_reconciled"] do
      assert Exchange.publish(topic, %{topic: topic}, exchange) == 1
      {^pid, message, 2_000} = scheduled()
      send(pid, message)
      GenServer.call(pid, :status)
    end

    assert {:ok, %{reconciles: 5}} = GenServer.call(pid, :show)
    assert Exchange.publish("ticket.7.branch.push", %{}, exchange) == 0
  end

  test "fallback tick rebinds a missing Exchange and plans from changed snapshots" do
    fixture()
    update(:snapshot, :none)
    pid = server(exchange: :queue_test_exchange)
    assert_received {:scheduled, ^pid, :tick, 60_000}
    assert_received {:scheduled, ^pid, initial, 2_000}
    send(pid, initial)
    assert {:ok, %{actions: []}} = GenServer.call(pid, :show)
    exchange = start_supervised!({Exchange, name: :queue_test_exchange})
    snapshot(["1", "2", "3"])
    send(pid, :tick)
    assert GenServer.call(pid, :status) == :running
    assert_received {:scheduled, ^pid, :tick, 60_000}
    {^pid, reconcile, 2_000} = scheduled()
    send(pid, reconcile)
    assert {:ok, %{actions: actions}} = GenServer.call(pid, :show)
    assert {:promote, "1"} in actions
    assert Exchange.publish("ticket.1.pr.merged", %{}, exchange) == 1
    {^pid, next, 2_000} = scheduled()
    snapshot(["1", "2", "3"], ["agent:queued", "agent:in-progress"])
    send(pid, next)
    assert {:ok, %{actions: []}} = GenServer.call(pid, :show)
  end

  test "writes ordering and holds, removes rows and owns table lifetime" do
    fixture()
    snapshot(["1", "2", "3"])
    pid = server(name: Server)
    boot(pid)
    assert Aiur.BuildQueue.status() == :running
    assert %{status: :running} = Aiur.BuildQueue.show(pid)
    assert Hints.sort_key("1") == {-1, 0}
    assert Hints.sort_key("2") == {0, 1}
    assert Hints.held?("2")
    assert :ets.info(Hints.table_name(), :read_concurrency)
    assert_raise ArgumentError, fn -> :ets.insert(Hints.table_name(), {"bad", {0, 0}, false}) end
    snapshot(["1", "2", "3"], ["agent:queued", "agent:parked"])
    assert :ok = Aiur.BuildQueue.reconcile_now()
    {^pid, parked, 2_000} = scheduled()
    send(pid, parked)
    GenServer.call(pid, :status)
    assert Hints.held?("1")
    update(:snapshot, :none)
    assert :ok = Aiur.BuildQueue.reconcile_now()
    {^pid, unknown, 2_000} = scheduled()
    send(pid, unknown)
    GenServer.call(pid, :status)
    assert Hints.held?("1")
    assert Hints.held?("2")
    snapshot(["1", "2", "3"], [])
    assert :ok = Aiur.BuildQueue.reconcile_now()
    {^pid, message, 2_000} = scheduled()
    send(pid, message)
    GenServer.call(pid, :status)
    assert :ets.tab2list(Hints.table_name()) == []
    stop_supervised!(Server)
    assert :ets.whereis(Hints.table_name()) == :undefined
    refute Hints.held?("2")
  end

  test "cold unknown snapshot preserves persisted item and queue holds" do
    fixture()

    Agent.update(Boundary, fn boundary ->
      {:ok, doc} = boundary.document
      queues = Enum.map(doc.queues, &%{&1 | held: true})
      %{boundary | document: {:ok, %{doc | queues: queues}}}
    end)

    pid = server()
    boot(pid)
    assert Hints.held?("1")
    assert Hints.held?("2")
  end

  test "unavailable claims retain withdrawal holds without withdrawing" do
    fixture()

    Agent.update(Boundary, fn boundary ->
      {:ok, doc} = boundary.document
      items = Enum.map(doc.items, fn item -> if item.issue_id == "3", do: %{item | promoted_at: ~U[2026-10-08 00:00:00Z]}, else: item end)
      %{boundary | document: {:ok, %{doc | items: items}}}
    end)

    snapshot(["1", "2", "3"], ["agent:queued", "agent:todo"])
    pid = server()
    boot(pid)
    assert {:ok, %{actions: actions}} = GenServer.call(pid, :show)
    assert {:begin_withdraw, "3"} in actions
    assert Hints.held?("3")
    send(pid, :tick)
    GenServer.call(pid, :status)
    assert_received {:scheduled, ^pid, :tick, 60_000}
    {^pid, message, 2_000} = scheduled()
    send(pid, message)
    assert {:ok, %{actions: next}} = GenServer.call(pid, :show)
    refute {:withdraw, "3"} in next
    assert Hints.held?("3")
  end

  test "server persists promotions and notifies demand; budget pause recovers on tick" do
    fixture()
    snapshot(["1", "2", "3"])
    update(:result, {:error, {:github, :local_hold, %{}}})
    pid = server()
    assert_received {:scheduled, ^pid, :tick, 60_000}
    assert_received {:scheduled, ^pid, initial, 2_000}
    send(pid, initial)
    assert GenServer.call(pid, :status) == :writes_paused
    [{call, {:ok, saved}}] = Agent.get(Boundary, & &1.calls)
    assert call == {:promote, "1"}
    assert [%{outcome: nil, issue_id: "1"}] = saved.intents
    update(:result, :ok)
    send(pid, :tick)
    GenServer.call(pid, :status)
    assert_received {:scheduled, ^pid, :tick, 60_000}
    {^pid, next, 2_000} = scheduled()
    send(pid, next)
    assert GenServer.call(pid, :status) == :running
    {:ok, persisted} = Agent.get(Boundary, & &1.document)
    assert Enum.find(persisted.items, &(&1.issue_id == "1")).promoted_at == DateTime.from_unix!(2_000, :millisecond)
    assert Enum.map(Agent.get(Boundary, & &1.calls), &elem(&1, 0)) == [{:promote, "1"}, {:promote, "1"}, {:demand, ["1"]}]
  end

  test "server executes marker actions and returns budget errors" do
    snapshot([])
    pid = server()
    boot(pid)
    assert GenServer.call(pid, {:write, :mark, "1"}) == :ok
    assert GenServer.call(pid, {:write, :unmark, "1"}) == :ok
    assert Enum.map(Agent.get(Boundary, & &1.calls), &elem(&1, 0)) == [{:ensure, ["agent:queued"]}, {:mark, "1", "agent:queued"}, {:unmark, "1", "agent:queued"}]
    update(:result, {:error, {:github, :local_hold, %{}}})
    assert GenServer.call(pid, {:write, :mark, "2"}) == {:error, {:github, :local_hold, %{}}}
    assert GenServer.call(pid, :status) == :writes_paused
    count = Agent.get(Boundary, &length(&1.calls))
    update(:result, :ok)
    assert GenServer.call(pid, {:write, :mark, "3"}) == {:error, :writes_paused}
    assert GenServer.call(pid, {:write, :unmark, "1"}) == {:error, :writes_paused}
    assert Agent.get(Boundary, &length(&1.calls)) == count
    assert GenServer.call(pid, :status) == :writes_paused
  end

  test "queue answers calls during scheduled retry wait and rechecks before writing" do
    fixture()
    snapshot(["1", "2", "3"])
    update(:result, {:error, :unavailable})
    pid = server()
    assert_received {:scheduled, ^pid, :tick, 60_000}
    assert_received {:scheduled, ^pid, initial, 2_000}
    send(pid, initial)
    assert GenServer.call(pid, :status, 500) == :running
    assert_received {:scheduled, ^pid, :retry_writes, 1_000}
    assert Enum.map(Agent.get(Boundary, & &1.calls), &elem(&1, 0)) == [{:promote, "1"}]
    assert {:ok, %{reconciles: 1}} = GenServer.call(pid, :show, 500)
    update(:result, :ok)
    snapshot(["1", "2", "3"], ["agent:queued", "agent:in-progress"])
    send(pid, :retry_writes)
    assert GenServer.call(pid, :status) == :running
    assert Enum.map(Agent.get(Boundary, & &1.calls), &elem(&1, 0)) == [{:promote, "1"}]
  end

  defp server(opts \\ []) do
    owner = self()

    defaults = [
      name: nil,
      settings: {:ok, settings(true)},
      tracker: Boundary,
      store: Boundary,
      claim_probe: Boundary,
      clock: fn -> Agent.get(Boundary, & &1.now) end,
      exchange: :absent_queue_exchange,
      schedule: fn pid, message, delay ->
        send(owner, {:scheduled, pid, message, delay})
        make_ref()
      end
    ]

    start_supervised!({Server, Keyword.merge(defaults, opts)})
  end

  defp settings(enabled), do: %Schema{build_queue: %Schema.BuildQueue{enabled: enabled}, tracker: %Schema.Tracker{}, polling: %Schema.Polling{}}
  defp update(key, value), do: Agent.update(Boundary, &Map.put(&1, key, value))

  defp scheduled do
    receive_barrier({:scheduled, pid, message, delay})
    {pid, message, delay}
  end

  defp boot(pid) do
    assert_received {:scheduled, ^pid, :tick, 60_000}
    assert_received {:scheduled, ^pid, message, 2_000}
    send(pid, message)
    assert GenServer.call(pid, :status) == :running
  end

  defp snapshot(ids, labels \\ ["agent:queued"]) do
    Agent.update(Boundary, fn state ->
      now = state.now + 1_000
      %{state | now: now, snapshot: {:ok, Map.new(ids, &{&1, %{labels: labels, updated_at: nil}}), now}}
    end)
  end

  defp fixture do
    queue = %Model.Queue{id: "q", name: "Q", kind: :list, root: nil, held: false, generation: 0, created_at: ~U[2026-10-08 00:00:00Z]}

    items =
      for id <- ["1", "2", "3"],
          do: %Model.Item{issue_id: id, queue_id: "q", position: if(id == "2", do: 1), hold: if(id == "2", do: :operator), override: nil, promoted_at: nil, added_at: queue.created_at}

    edge = %Model.Edge{prerequisite: "1", dependent: "3", source: :native}
    update(:document, {:ok, %{queues: [queue], items: items, edges: [edge], intents: [], latches: []}})
  end
end
