defmodule Aiur.Orchestrator.QueueReadyAdmissionTest do
  use Aiur.TestSupport
  import ExUnit.CaptureIO
  alias Aiur.BuildQueue.{Hints, Model, Planner, ReadModel, Reconcile}
  alias Aiur.{BuildQueueCLI, Issue}
  alias Aiur.GitHub.HoldPressure
  alias Aiur.Orchestrator.{BuildQueueClaimProbe, Dispatcher, State, TrackerTasks}

  defmodule Probe do
    use GenServer
    alias Aiur.GitHub.HoldPressure
    alias Aiur.Orchestrator.BuildQueueClaimProbe
    def start_link(data), do: GenServer.start_link(__MODULE__, data, name: __MODULE__)
    def next_set, do: BuildQueueClaimProbe.next_set(__MODULE__)
    def declines(ids), do: BuildQueueClaimProbe.declines(__MODULE__, ids)
    def budget_holds, do: if(Process.whereis(:queue_budget_hold_monitor), do: HoldPressure.active(name: :queue_budget_hold_monitor), else: [])
    @impl true
    def init(data), do: {:ok, data}
    @impl true
    def handle_call(:read_model, _from, data), do: {:reply, data.model, data}

    def handle_call(request, from, data) do
      {:reply, reply, runtime} = Aiur.Orchestrator.handle_call(request, from, data.runtime)
      {:reply, reply, %{data | runtime: runtime}}
    end
  end

  setup do
    test_pid = self()
    path = Workflow.workflow_file_path()
    original = File.read!(path)

    write_workflow_file!(path, tracker_kind: "github", tracker_repo: "owner/repo", tracker_label_prefix: "agent", max_concurrent_agents: 10)
    File.write!(path, File.read!(path) <> "\nbuild_queue:\n  set_order: ranked\n  max_active_sets: null\n  spill_reserve_slots: 0\n")
    Aiur.WorkflowStore.force_reload()

    :ets.new(Hints.table_name(), [:named_table, :set])
    on_exit(fn -> File.write!(path, original) end)
    on_exit(fn -> Aiur.TestSupport.stop_test_runners(test_pid) end)
    :ok
  end

  test "later set's hand-labelled ready members start while earlier sets only have started or done members" do
    {model, runtime, issues} = fixture([])
    later = List.last(model.queues)
    assert Enum.map(later.items, & &1.state) == [:overridden, :overridden, :overridden]

    final = dispatch(runtime, issues)

    assert Enum.sort(Map.keys(final.running)) == ~w(1 3 4 5)
    pid = start_supervised!({Probe, %{model: model, runtime: runtime}})
    output = capture_io(fn -> assert BuildQueueCLI.run(server: pid, claim_probe: Probe) == 0 end)
    assert output =~ "#3  overridden (todo not set by the queue)"
  end

  test "queue show names the dispatch decline that keeps ready members from starting" do
    {model, runtime, issues} = fixture(["area:ui"])

    final = dispatch(runtime, issues)

    assert Map.keys(final.running) == ["1"]
    pid = start_supervised!({Probe, %{model: model, runtime: final}})
    output = capture_io(fn -> assert BuildQueueCLI.run(server: pid, claim_probe: Probe) == 0 end)
    assert output =~ "not admitted for dispatch: design_required (#3, #4, #5)"
    assert output =~ "dispatch declined: design_required"

    json = capture_io(fn -> BuildQueueCLI.run(server: pid, claim_probe: Probe, json: true) end) |> Jason.decode!()
    assert Enum.map(List.last(json["queues"])["items"], & &1["dispatch_decline"]) == List.duplicate("design_required", 3)
  end

  test "queue show names an unexpired GitHub budget hold and its reset time" do
    {model, runtime, issues} = fixture(["area:ui"])
    final = dispatch(runtime, issues)
    pid = start_supervised!({Probe, %{model: model, runtime: final}})
    monitor = :queue_budget_hold_monitor
    start_supervised!({HoldPressure, name: monitor})
    reset_at = DateTime.add(DateTime.utc_now(), 600)
    HoldPressure.record(%{resource: "core", reset_at: reset_at}, name: monitor)
    HoldPressure.record(%{resource: "graphql", reset_at: DateTime.add(DateTime.utc_now(), -1)}, name: monitor)
    HoldPressure.record(%{resource: "core", reset_at: DateTime.add(DateTime.utc_now(), 3)}, name: monitor)

    output = capture_io(fn -> assert BuildQueueCLI.run(server: pid, claim_probe: Probe) == 0 end)

    note = "GitHub budget hold core until #{DateTime.to_iso8601(reset_at)}"
    assert output =~ "not admitted for dispatch: design_required (#3, #4, #5); #{note}\n"
    assert output =~ "\n#{note}\n"
    refute output =~ "graphql until"
  end

  test "declines cover tuple reasons, claimed tickets and fleet-wide holds" do
    {_model, runtime, _issues} = fixture([])

    runtime = %{
      runtime
      | dispatch_declines: %{"3" => {:fast_lane_share, 5, 5}, "4" => {:stale_after_revalidation, :design_required}},
        claimed: MapSet.put(runtime.claimed, "5")
    }

    assert BuildQueueClaimProbe.declines(runtime, ~w(3 4 5 6)) ==
             %{"3" => "fast_lane_share", "4" => "design_required", "5" => "claimed_or_scheduled", "6" => nil}

    held = %{runtime | capacity_hold: %{signal: :memory, held_since_ms: nil}}
    assert BuildQueueClaimProbe.declines(held, ~w(3 6)) == %{"3" => "host_pressure", "6" => "host_pressure"}
  end

  defp dispatch(runtime, issues) do
    runtime
    |> Dispatcher.choose_issues(issues,
      issue_fetcher: fn [id] -> {:ok, [Enum.find(issues, &(&1.id == id))]} end,
      blocked_by_hydrator: fn issue -> {:ok, issue} end,
      rework_head_fetcher: fn _identifier -> {:error, :not_found} end,
      runner: fn _issue, _, _ -> :ok end
    )
    |> drain()
  end

  # Set "blockers" is started, set "simplify" is done, set "dashboard" is ready.
  defp fixture(later_labels) do
    now = System.system_time(:millisecond)
    time = DateTime.from_unix!(now, :millisecond)

    queues =
      for {name, rank} <- [{"blockers", 0}, {"simplify", 1}, {"dashboard", 2}],
          do: %Model.Queue{id: name, name: name, rank: rank, kind: :list, root: nil, held: false, generation: 0, created_at: time}

    items =
      for {id, queue, promoted_at} <- [{"1", "blockers", time}, {"2", "simplify", time}, {"3", "dashboard", nil}, {"4", "dashboard", nil}, {"5", "dashboard", nil}],
          do: %Model.Item{
            issue_id: id,
            queue_id: queue,
            position: String.to_integer(id),
            promoted_at: promoted_at,
            added_at: time,
            hold: nil,
            override: if(is_nil(promoted_at), do: :manual_promotion)
          }

    document = %{queues: queues, items: items, edges: [], intents: [], latches: []}
    state_labels = %{"1" => "agent:in-progress", "2" => "agent:done"}

    observations =
      Map.new(items, fn item ->
        done? = item.issue_id == "2"

        {item.issue_id,
         %Model.Observation{
           issue_id: item.issue_id,
           open?: not done?,
           labels: ["agent:queued", Map.get(state_labels, item.issue_id, "agent:todo")],
           state_reason: if(done?, do: "completed"),
           pr: nil,
           observed_at_ms: now
         }}
      end)

    issues =
      for id <- ~w(3 4 5),
          do: %Issue{id: id, identifier: "repo##{id}", title: "ticket", state: "todo", priority: 2, blocked_by: [], labels: later_labels}

    runtime = %State{
      snapshot_key: self(),
      max_concurrent_agents: 10,
      effective_concurrent_agents: 10,
      running: %{"1" => %{identifier: "repo#1", worker_host: nil}},
      claimed: MapSet.new(["1"]),
      last_polled_issues: Map.new(issues, &{&1.id, &1})
    }

    input =
      struct!(
        Planner.Input,
        Map.to_list(document) ++ [now_ms: now, observations: observations, opts: [label_prefix: "agent", observation_max_age_ms: 60_000]]
      )

    {projections, _} = Planner.plan(input)
    Reconcile.write_hints(projections, MapSet.new(), document)

    model =
      ReadModel.build(%{status: :running, clock: fn -> now end, document: document, settings: Config.settings!(), projections: projections, observations: observations})

    {model, runtime, issues}
  end

  defp drain(state) do
    case Map.keys(state.tracker_tasks) do
      [] ->
        state

      [ref | _] ->
        receive_barrier({^ref, result})
        {:handled, next} = TrackerTasks.result(state, ref, result)
        drain(next)
    end
  end
end
