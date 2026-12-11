defmodule Aiur.BuildQueueCLITest do
  use ExUnit.Case, async: false
  import ExUnit.CaptureIO
  alias Aiur.{BuildQueue, BuildQueueCLI, Config.Schema}
  alias Aiur.BuildQueue.{Model, ReadModel, Server}

  defmodule Boundary do
    def open_issue_labels(_age), do: {:ok, %{"1" => %{labels: ["agent:queued"]}, "2" => %{labels: ["agent:queued"]}}, 1_000}
    def load, do: {:ok, Aiur.BuildQueueCLITest.document()}
    def status(_ids), do: :unavailable
    def save(_doc), do: :ok
  end

  test "public show returns schema v1 and CLI JSON preserves real server order and prerequisites" do
    owner = self()

    pid =
      start_supervised!(
        {Server,
         name: nil,
         tracker: Boundary,
         store: Boundary,
         claim_probe: Boundary,
         build_order_projection: :absent_queue_cli_projection,
         settings: {:ok, settings()},
         clock: fn -> 2_000 end,
         exchange: :absent_queue_cli_exchange,
         schedule: fn pid, msg, _delay ->
           send(owner, {pid, msg})
           make_ref()
         end}
      )

    assert_received {^pid, {:reconcile, token}}
    send(pid, {:reconcile, token})
    model = BuildQueue.show(pid)
    assert Map.keys(model) |> Enum.sort() == Enum.sort([:schema_version, :page, :instance, :snapshot, :status, :build_queue, :sources, :queues, :order])
    assert model.build_queue == %{build_order_source: false}
    assert model.schema_version == 1
    assert model.page == "build-queue"
    assert [queue] = model.queues
    assert [first, second] = queue.items
    assert first.number == 1
    assert first.downstream_open == 1
    assert second.number == 2
    assert [%{number: 1, source: :list, verdict: :pending, trigger: :pr_opened, stage: nil, optimistic: false}] = second.prerequisites
    assert model.sources["tracker_observation"].age_ms == 1_000
    output = capture_io(fn -> assert BuildQueueCLI.run(server: pid, json: true, queue: "paseo") == 0 end)
    json = Jason.decode!(output)
    assert json["build_queue"] == %{"build_order_source" => false}
    assert hd(json["queues"])["name"] == "paseo"
    refute output =~ "title"
    refute output =~ "body"
  end

  test "stale build order source retains observation time and renders its age" do
    model = ReadModel.build(state())
    source = %{state: :ok, observed_at: ~U[2026-10-08 00:00:00Z], age_ms: 920_000, freshness: :stale, partial: false, reasons: [:delivery_staleness]}
    model = %{model | sources: Map.put(model.sources, "build_order:2573", source)}
    pid = read_server(model)
    output = capture_io(fn -> assert BuildQueueCLI.run(server: pid) == 0 end)
    assert output =~ "stale (15m ago)"
    assert output =~ "2026-10-08T00:00:00Z"
    json = capture_io(fn -> BuildQueueCLI.run(server: pid, json: true) end) |> Jason.decode!()
    assert json["sources"]["build_order:2573"]["freshness"] == "stale"
    assert json["sources"]["build_order:2573"]["age_ms"] == 920_000
    unknown = %{model | sources: Map.put(model.sources, "build_order:2573", %{source | freshness: :unknown})}
    output = capture_io(fn -> BuildQueueCLI.run(server: read_server(unknown, :unknown_age)) end)
    assert output =~ "unknown (15m ago)"
  end

  test "unreconciled items expose unknown progress and rank instead of invented zero" do
    model = ReadModel.build(state())
    assert [queue] = model.queues
    assert queue.counts == %{ready: nil, startable: nil, started: nil, done: nil}
    assert queue.state == :waiting
    assert queue.progress.percent == nil
    assert queue.progress.completed == nil
    assert Enum.all?(queue.items, &(&1.state == :unknown and &1.downstream_open == nil and &1.rank == nil))
    output = capture_io(fn -> BuildQueueCLI.run(server: read_server(model)) end)
    assert output =~ "paseo  unknown"
    assert output =~ "tracker_observation  observed unknown  unknown"
    assert output =~ "ready unknown / startable unknown / started unknown / done unknown"
    refute output =~ "0%"
    refute output =~ "0 downstream"
    empty_state = state()
    empty_state = %{empty_state | document: %{empty_state.document | items: [], edges: []}}
    empty_model = ReadModel.build(empty_state)
    assert hd(empty_model.queues).counts == %{ready: nil, startable: nil, started: nil, done: nil}
    output = capture_io(fn -> BuildQueueCLI.run(server: read_server(empty_model, :empty_unknown)) end)
    assert output =~ "ready unknown / startable unknown / started unknown / done unknown"
  end

  test "queue show reports a set critical path, startable count, and queue order in JSON and text" do
    model = ReadModel.build(state())
    pid = read_server(model)
    output = capture_io(fn -> BuildQueueCLI.run(server: pid) end)
    assert output =~ "startable unknown"
    assert output =~ "effort weight 1"
    assert output =~ "queue order  actual paseo  declared unavailable"
    json = capture_io(fn -> BuildQueueCLI.run(server: pid, json: true) end) |> Jason.decode!()
    assert hd(json["queues"])["effort_weight"] == 1
    assert json["order"]["actual"] == ["paseo"]
    assert json["queues"] |> hd() |> Map.fetch!("counts") |> Map.has_key?("startable")
  end

  test "queue order compares actual ranks with Build Order root dependency order" do
    created_at = ~U[2026-10-08 00:00:00Z]
    first = %Model.Queue{id: "q-0001", name: "feature first", kind: :build_order, root: "1", held: false, generation: 0, created_at: created_at, rank: 1}
    second = %Model.Queue{id: "q-0002", name: "feature second", kind: :build_order, root: "2", held: false, generation: 0, created_at: created_at, rank: 0}
    edge = %Model.Edge{prerequisite: "1", dependent: "2", source: :build_order}
    document = %{queues: [first, second], items: [], edges: [edge], intents: [], latches: []}

    model = ReadModel.build(%{state() | document: document})

    assert model.order == %{
             actual: ["feature second", "feature first"],
             declared: ["feature first", "feature second"],
             source: :build_order_roots
           }

    output = capture_io(fn -> BuildQueueCLI.run(server: read_server(model, :order_warning), verb: :order) end)
    assert output =~ "WARNING: actual queue rank differs from declared order"
  end

  test "queue show prints the blocker from its computed critical path" do
    [queue] = document().queues
    queue = %{queue | held: false}
    items = for id <- ["11", "12"], do: %Model.Item{issue_id: id, queue_id: queue.id, position: String.to_integer(id), hold: nil, override: nil, promoted_at: nil, added_at: queue.created_at}
    document = %{queues: [queue], items: items, edges: [], intents: [], latches: []}
    observations = Map.new(["11", "12"], &{&1, %Model.Observation{issue_id: &1, open?: true, labels: ["agent:queued"], state_reason: nil, pr: nil, observed_at_ms: 2_000}})
    projections = Enum.map(["11", "12"], &%{issue_id: &1, state: :ready, verdict: :ready, reason: nil, rank: {0, 1, 0, 0, &1}})

    model =
      ReadModel.build(
        Map.merge(state(), %{
          document: document,
          observations: observations,
          projections: projections,
          native_blockers: %{"11" => {:ok, [%{number: 3141, state: "open", open?: true}]}}
        })
      )

    output = capture_io(fn -> BuildQueueCLI.run(server: read_server(model, :critical_path)) end)
    assert output =~ "critical path: #3141 gates 1"
    assert output =~ "waiting on #3141 (github)"
  end

  test "items follow planner start order, and a stale observation hides held projections" do
    observations = Map.new(["1", "2"], &{&1, %Model.Observation{issue_id: &1, open?: true, labels: ["agent:queued"], state_reason: nil, pr: nil, observed_at_ms: 1_500}})
    projections = [%{issue_id: "2", state: :waiting, verdict: :waiting, rank: {0, 3, 2, 0, "2"}}, %{issue_id: "1", state: :ready, verdict: :ready, rank: {-1, 3, 1, 0, "1"}}]
    current = %{state() | projections: projections, observations: observations}
    assert [%{number: 2, state: :waiting}, %{number: 1, state: :ready, downstream_open: 1}] = hd(ReadModel.build(current).queues).items
    stale = %{current | clock: fn -> 1_500 + 86_400_000 end}
    model = ReadModel.build(stale)
    assert Enum.all?(hd(model.queues).items, &(&1.state == :unknown and &1.rank == nil))
    assert hd(model.queues).counts == %{ready: nil, startable: nil, started: nil, done: nil}
    output = capture_io(fn -> BuildQueueCLI.run(server: read_server(model)) end)
    assert output =~ "ready unknown / startable unknown / started unknown / done unknown"
  end

  test "disabled still prints JSON status and exits one through control marker" do
    pid = start_supervised!({Server, name: nil, settings: {:ok, %{settings() | build_queue: %Schema.BuildQueue{enabled: false}}}})
    output = capture_io(fn -> assert BuildQueueCLI.run(server: pid, json: true) == 1 end)
    assert %{"status" => "disabled", "queues" => []} = Jason.decode!(output)
    output = capture_io(fn -> Aiur.AgentControlCLI.queue(server: pid, json: true) end)
    assert output =~ "\"status\":\"disabled\""
    assert output =~ "__AIUR_CONTROL_EXIT__:1"
  end

  test "invalid and missing queue selections refuse without printing a success envelope" do
    pid = read_server(ReadModel.build(state()))

    for queue <- ["absent", "", 42] do
      output = capture_io(fn -> assert BuildQueueCLI.run(server: pid, queue: queue, error_fun: &IO.puts/1) == 1 end)
      assert output =~ "aiur: queue show"
      refute output =~ "build queue  running"
    end
  end

  test "queue headers, JSON and prerequisite reasons follow the effective trigger" do
    observation = %Model.Observation{issue_id: "1", open?: true, labels: ["agent:ci-wait"], state_reason: nil, pr: :open, pr_number: 99, observed_at_ms: 1_500}
    base = %{state() | observations: %{"1" => observation}}

    for {override, trigger, source, text} <- [
          {nil, :pr_opened, :config, "start on pr_opened (default)"},
          {:pr_ci_green, :pr_ci_green, :queue, "start on pr_ci_green"},
          {:pr_merged, :pr_merged, :queue, "start on pr_merged"}
        ] do
      document = %{base.document | queues: Enum.map(base.document.queues, &%{&1 | start_trigger: override})}
      model = ReadModel.build(%{base | document: document})
      pid = read_server(model, trigger)
      human = capture_io(fn -> assert BuildQueueCLI.run(server: pid) == 0 end)
      assert human =~ text
      expected = if trigger == :pr_opened, do: "#1 optimistic (pr_opened)", else: "#1 needs #{trigger} (now pr_opened, PR #99)"
      assert human =~ expected
      json = capture_io(fn -> assert BuildQueueCLI.run(server: pid, json: true) == 0 end) |> Jason.decode!()
      assert [queue] = json["queues"]
      assert queue["start_trigger"] == Atom.to_string(trigger)
      assert queue["start_trigger_source"] == Atom.to_string(source)
      edge = queue["items"] |> Enum.find(&(&1["number"] == 2)) |> Map.fetch!("prerequisites") |> hd()
      assert edge["stage"] == "pr_opened"
      assert edge["trigger"] == Atom.to_string(trigger)
      assert edge["optimistic"] == (trigger == :pr_opened)
    end
  end

  test "stale prerequisites render unknown instead of a reached optimistic stage" do
    observation = %Model.Observation{issue_id: "1", open?: true, labels: ["agent:ci-wait"], state_reason: nil, pr: :open, observed_at_ms: 1_500}
    document = %{document() | queues: Enum.map(document().queues, &%{&1 | start_trigger: :pr_opened})}
    stale = %{state() | document: document, observations: %{"1" => observation}, clock: fn -> 86_400_000 end}
    model = ReadModel.build(stale)
    edge = hd(Enum.find(hd(model.queues).items, &(&1.number == 2)).prerequisites)
    assert edge.verdict == :unknown
    refute edge.optimistic
    output = capture_io(fn -> BuildQueueCLI.run(server: read_server(model)) end)
    assert output =~ "#1 unknown: stale observation"
    refute output =~ "#1 optimistic"
  end

  test "older daemon payloads filter satisfied prerequisites and retain legacy waiting text" do
    model = ReadModel.build(state())
    [queue] = model.queues
    legacy_edges = [%{number: 12, verdict: :satisfied, source: :native}, %{number: 13, verdict: :pending, source: :native}]
    legacy_items = Enum.map(queue.items, &%{&1 | prerequisites: legacy_edges})

    for missing <- [[:set_rank], [:counts, :next]] do
      legacy_queue = queue |> Map.drop([:start_trigger, :start_trigger_source] ++ missing) |> Map.put(:state, :next) |> Map.put(:held, false) |> Map.put(:items, legacy_items)
      legacy_model = %{model | queues: [legacy_queue]}
      output = capture_io(fn -> assert BuildQueueCLI.run(server: read_server(legacy_model, {:legacy, missing})) == 0 end)
      assert output =~ "#13 pending (native)"
      refute output =~ "#12"
      refute output =~ "start on"
      refute output =~ "set rank"
      refute output =~ "NEXT"
    end
  end

  test "queue add JSON returns versioned per-ticket outcomes" do
    pid = start_supervised!({Aiur.BuildQueueCLITest.JsonMutationServer, []})
    output = capture_io(fn -> assert BuildQueueCLI.run(server: pid, verb: :add, ids: ["1", "3"], json: true, caller_agent_workspace: "") == 1 end)

    assert %{
             "schema_version" => 1,
             "command" => "queue add",
             "results" => [
               %{"id" => "#1", "status" => "ok", "outcome" => "added", "message" => "ok"},
               %{"id" => "#3", "status" => "error", "outcome" => "closed", "message" => "closed"}
             ]
           } = Jason.decode!(output)
  end

  test "queue add Build Order JSON includes each accepted member" do
    pid = start_supervised!({Aiur.BuildQueueCLITest.BuildOrderJsonMutationServer, []})

    output = capture_io(fn -> assert BuildQueueCLI.run(server: pid, verb: :add, build_order: 99, json: true) == 0 end)

    assert %{
             "schema_version" => 1,
             "command" => "queue add",
             "results" => [
               %{"id" => "Build Order #99", "status" => "ok", "outcome" => "added"},
               %{"id" => "#1", "status" => "ok", "outcome" => "added"},
               %{"id" => "#2", "status" => "ok", "outcome" => "added"}
             ]
           } = Jason.decode!(output)

    human_pid = start_supervised!({Aiur.BuildQueueCLITest.BuildOrderJsonMutationServer, []}, id: :build_order_json_human)
    human_output = capture_io(fn -> assert BuildQueueCLI.run(server: human_pid, verb: :add, build_order: 99) == 0 end)
    assert human_output == "Build Order #99: ok\n"
  end

  @spec document() :: map()
  def document do
    queue = %Model.Queue{id: "q", name: "paseo", kind: :list, root: nil, held: true, generation: 0, created_at: ~U[2026-10-08 00:00:00Z]}
    items = for id <- ["1", "2"], do: %Model.Item{issue_id: id, queue_id: "q", position: String.to_integer(id), hold: nil, override: nil, promoted_at: nil, added_at: queue.created_at}
    %{queues: [queue], items: items, edges: [%Model.Edge{prerequisite: "1", dependent: "2", source: :list}], intents: [], latches: []}
  end

  defp settings, do: %Schema{build_queue: %Schema.BuildQueue{}, tracker: %Schema.Tracker{}, polling: %Schema.Polling{}}
  defp state, do: %{clock: fn -> 2_000 end, status: :running, document: document(), projections: [], observations: %{}, settings: settings()}

  defp read_server(model, id \\ Aiur.BuildQueueCLITest.ReadServer) do
    start_supervised!(Supervisor.child_spec({Aiur.BuildQueueCLITest.ReadServer, model: model}, id: id))
  end

  defmodule ReadServer do
    use GenServer
    def start_link(opts), do: GenServer.start_link(__MODULE__, opts)
    @impl true
    def init(opts), do: {:ok, Keyword.fetch!(opts, :model)}
    @impl true
    def handle_call(:read_model, _from, model), do: {:reply, model, model}
  end

  defmodule JsonMutationServer do
    use GenServer
    def start_link(opts), do: GenServer.start_link(__MODULE__, opts)
    @impl true
    def init(_opts), do: {:ok, nil}
    @impl true
    def handle_call({:mutate, {:add, ["1"], _opts}}, _from, state), do: {:reply, :ok, state}
    def handle_call({:mutate, {:add, ["3"], _opts}}, _from, state), do: {:reply, {:error, :closed}, state}
  end

  defmodule BuildOrderJsonMutationServer do
    use GenServer
    def start_link(opts), do: GenServer.start_link(__MODULE__, opts)
    @impl true
    def init(_opts), do: {:ok, %{queues: [%{root: 99, items: [%{number: 1}, %{number: 2}]}]}}
    @impl true
    def handle_call({:mutate, {:adopt, 99, nil}}, _from, state), do: {:reply, {:ok, []}, state}
    def handle_call(:read_model, _from, state), do: {:reply, state, state}
  end
end
