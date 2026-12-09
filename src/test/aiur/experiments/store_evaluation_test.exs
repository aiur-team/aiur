defmodule Aiur.Experiments.StoreEvaluationTest do
  use ExUnit.Case, async: false
  import Aiur.TestSupport, only: [receive_barrier: 1]
  import ExUnit.CaptureIO
  alias Aiur.Experiments
  alias Aiur.Experiments.{Evaluator, Paths, Snapshot, Store}

  setup do
    root = Path.join(System.tmp_dir!(), "snapshots-#{System.unique_integer([:positive])}")
    repo = Path.join(root, "repo")
    capture = Path.join(root, "capture")
    File.mkdir_p!(Path.join(repo, ".aiur/experiments/packs"))
    File.mkdir_p!(capture)
    previous = Application.get_env(:aiur, :experiments_dir)
    Application.put_env(:aiur, :experiments_dir, Path.join(root, "state"))
    {:ok, _apps} = Application.ensure_all_started(:phoenix_pubsub)
    :ok = Aiur.TestSupport.ensure_pubsub_running()
    source = %{"kind" => "event_interval", "start" => "job.started", "end" => "job.finished", "unit_key" => "/id", "attrs" => %{"complexity" => "/complexity"}}
    metric = %{id: "latency", label: "Latency", unit: "ms", unit_of_analysis: "job", kind: "duration", better: "lower", default_direction: "decrease", group: "flow", requires: [], source: source}
    pack = %{schema_version: 1, id: "app", version: "1", metrics: [metric]}
    File.write!(Path.join(repo, ".aiur/experiments/packs/app.json"), Jason.encode!(pack))
    File.write!(Path.join(capture, "coverage.json"), Jason.encode!(%{"app/latency" => "2026-10-01T00:00:00Z"}))
    events = [event("one", "job.started", "2026-10-01T01:00:00Z"), event("one", "job.finished", "2026-10-01T02:00:00Z"), event("open", "job.started", "2026-10-01T03:00:00Z")]
    File.write!(Path.join(capture, "events-2026-10.ndjson"), Enum.map_join(events, "\n", &Jason.encode!/1) <> "\n")
    ctx = %{repo_path: repo, capture_root: capture, clock: ~U[2026-10-02 00:00:00Z]}
    owner = self()
    controller = start_supervised!({Agent, fn -> :empty end})

    evaluate = fn _, _, _ ->
      case Agent.get(controller, & &1) do
        :raise ->
          raise "broken evaluator"

        :hold ->
          send(owner, {:evaluating, self()})

          receive do
            :release -> %{"app/latency" => %{observations: []}}
          end

        :hold_large ->
          send(owner, {:evaluating, self()})

          receive do
            :release -> large_fixture()
          end

        :oversized ->
          %{"app/latency" => %{observations: for(n <- 1..50_001, do: %{unit_id: to_string(n), value: n, at: "2026-10-01T01:00:00Z", attrs: %{}})}}

        :empty ->
          %{"app/latency" => %{observations: []}}
      end
    end

    ctx = Map.put(ctx, :evaluate, evaluate)
    writer = start_supervised!({Store, catalog_context: ctx})

    on_exit(fn ->
      if previous, do: Application.put_env(:aiur, :experiments_dir, previous), else: Application.delete_env(:aiur, :experiments_dir)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    %{ctx: ctx, controller: controller, writer: writer}
  end

  defp event(unit, topic, at), do: %{metric_ref: "app/latency", unit: unit, topic: topic, at: at, attrs: %{complexity: 3}}

  defp large_fixture do
    rows =
      for n <- 1..8_000,
          do: %{unit_id: to_string(n), value: n, at: "2026-10-01T01:00:00Z", attrs: %{}}

    %{"app/latency" => %{coverage: %{state: :captured}, observations: rows}}
  end

  defp attrs do
    %{
      id: "freeze-fixture",
      title: "Frozen baseline",
      design: %{kind: "before_after", change: %{type: "manual", ref: "deploy", time: "2026-10-02T00:00:00Z"}},
      windows: %{before: %{start: "2026-10-01T00:00:00Z", end: "2026-10-02T00:00:00Z"}, after: %{start: "2026-10-02T00:00:00Z", end: "2026-10-03T00:00:00Z"}},
      metrics: [%{ref: "app/latency"}]
    }
  end

  test "oversized create persists nothing and can retry the same id", %{controller: controller} do
    Agent.update(controller, fn _ -> :oversized end)
    assert {:error, {:too_many_observations, %{"app/latency" => 50_001}}} = Experiments.create(attrs())
    refute File.exists?(Paths.experiment("freeze-fixture"))
    assert {:ok, []} = Paths.ids()
    Agent.update(controller, fn _ -> :empty end)
    assert {:ok, %{id: "freeze-fixture", existing: false}} = Experiments.create(attrs())
  end

  test "raising create and freeze evaluators leave writer alive", %{controller: controller, writer: writer} do
    Agent.update(controller, fn _ -> :raise end)
    assert {:error, {:evaluation_failed, "broken evaluator"}} = Experiments.create(attrs())
    refute File.exists?(Paths.experiment("freeze-fixture"))
    assert Process.alive?(writer)
    assert {:ok, spec} = Experiments.create(attrs(), freeze: false)
    assert {:error, {:evaluation_failed, "broken evaluator"}} = Experiments.freeze(spec.id)
    assert Process.alive?(writer)
    assert {:ok, nil} = Snapshot.latest(spec.id, "before")
    Agent.update(controller, fn _ -> :empty end)
    assert {:ok, snapshot} = Experiments.freeze(spec.id)
    assert snapshot["revision"] == 1
  end

  test "evaluation is outside writer, concurrent work is bounded and amendments remain responsive", %{controller: controller, writer: writer} do
    assert {:ok, spec} = Experiments.create(attrs(), freeze: false)
    Agent.update(controller, fn _ -> :hold end)
    freeze = Task.async(fn -> Experiments.freeze(spec.id) end)
    assert_receive {:evaluating, evaluator}, 1_000
    refute evaluator == writer
    assert Experiments.export_analysis_input(spec.id) == {:error, :evaluation_busy}
    assert {:ok, changed} = Experiments.amend(spec.id, %{title: "Amended while evaluating"}, "operator")
    assert changed.title == "Amended while evaluating"
    send(evaluator, :release)
    assert Task.await(freeze) == {:error, :stale_preparation}
    assert {:ok, nil} = Snapshot.latest(spec.id, "before")
  end

  test "create runs under task supervision and timeout leaves no experiment", %{controller: controller, writer: writer} do
    Agent.update(controller, fn _ -> :hold end)
    create = Task.async(fn -> Experiments.create(attrs()) end)
    assert_receive {:evaluating, evaluator}, 1_000
    assert evaluator in Task.Supervisor.children(Aiur.TaskSupervisor)
    refute evaluator == writer
    refute File.exists?(Paths.experiment("freeze-fixture"))
    state = :sys.get_state(writer)
    send(writer, {:evaluation_timeout, state.evaluation.token})
    assert Task.await(create) == {:error, :evaluation_timeout}
    refute File.exists?(Paths.experiment("freeze-fixture"))
    assert {:ok, []} = Paths.ids()
    assert Process.alive?(writer)
  end

  test "deadline kills the evaluator and refuses late persistence", %{
    controller: controller,
    writer: writer
  } do
    assert {:ok, spec} = Experiments.create(attrs(), freeze: false)
    Agent.update(controller, fn _ -> :hold end)
    freeze = Task.async(fn -> Experiments.freeze(spec.id) end)
    assert_receive {:evaluating, evaluator}, 1_000
    monitor = Process.monitor(evaluator)
    state = :sys.get_state(writer)
    send(writer, {:evaluation_timeout, state.evaluation.token})
    assert Task.await(freeze) == {:error, :evaluation_timeout}
    assert_receive {:DOWN, ^monitor, :process, ^evaluator, :killed}, 1_000
    assert Process.alive?(writer)
    assert {:ok, nil} = Snapshot.latest(spec.id, "before")
    Agent.update(controller, fn _ -> :empty end)
    assert {:ok, snapshot} = Experiments.freeze(spec.id)
    assert snapshot["revision"] == 1
  end

  test "freeze RPC acknowledges a held 14-day baseline in under one second and retries reuse the snapshot",
       %{controller: controller, ctx: ctx} do
    attrs = put_in(attrs(), [:windows, :before, :start], "2026-09-18T00:00:00Z")
    assert {:ok, %{id: id}} = Experiments.create(attrs, freeze: false)
    :ok = Experiments.subscribe()
    Agent.update(controller, fn _ -> :hold_large end)

    args = [id, "--window", "before", "--reason", "baseline complete", "--json"]
    started = System.monotonic_time(:millisecond)

    task =
      Task.async(fn ->
        capture_io(fn -> Aiur.AgentControlCLI.experiments(verb: :freeze, argv: args) end)
      end)

    output = Task.await(task, 1_000)
    assert System.monotonic_time(:millisecond) - started < 1_000
    [json, "__AIUR_CONTROL_EXIT__:0"] = String.split(output, "\n", trim: true)
    assert %{"job_id" => job, "status" => "pending"} = Jason.decode!(json)
    receive_barrier({:evaluating, evaluator})

    assert {:ok, %{job_id: ^job, status: :pending}} =
             Experiments.enqueue_freeze(id, "before", "baseline complete")

    assert {:ok, %{snapshots: [], freeze_jobs: %{"before" => %{job_id: ^job, status: :pending}}}} =
             Experiments.freeze_detail(id)

    send(evaluator, :release)
    receive_barrier({:experiments_changed, ^id})

    assert {:ok, %{snapshots: [snapshot], freeze_jobs: %{"before" => %{job_id: ^job, status: :frozen}}}} =
             Experiments.freeze_detail(id)

    assert %{
             "observation_count" => 8_000,
             "revision" => 1,
             "sha256" => sha,
             "window" => %{"start" => "2026-09-18T00:00:00Z", "end" => "2026-10-02T00:00:00Z"}
           } = snapshot

    assert {:ok, %{job_id: ^job, status: :frozen, revision: 1, sha256: ^sha}} =
             Experiments.enqueue_freeze(id, "before", "baseline complete")

    assert {:ok, [^snapshot]} = Snapshot.all(id)

    stop_supervised!(Store)
    start_supervised!({Store, catalog_context: ctx})

    assert {:ok, %{freeze_jobs: %{"before" => %{job_id: ^job, status: :frozen, sha256: ^sha}}}} =
             Experiments.freeze_detail(id)

    assert {:ok, %{existing: ^snapshot}} =
             Snapshot.prepare(id, "before",
               freeze_job_id: job,
               reason: "baseline complete",
               context: ctx
             )
  end

  test "freeze job reports its deadline failure and permits a retry with the same job ID", %{
    controller: controller,
    writer: writer
  } do
    assert {:ok, %{id: id}} = Experiments.create(attrs(), freeze: false)
    :ok = Experiments.subscribe()
    Agent.update(controller, fn _ -> :hold end)
    assert {:ok, %{job_id: job, status: :pending}} = Experiments.enqueue_freeze(id, nil, nil)
    receive_barrier({:evaluating, _evaluator})
    send(writer, {:evaluation_timeout, :sys.get_state(writer).evaluation.token})

    assert {:ok,
            %{
              snapshots: [],
              freeze_jobs: %{
                "before" => %{job_id: ^job, status: :failed, error: ":evaluation_timeout"}
              }
            }} = Experiments.freeze_detail(id)

    Agent.update(controller, fn _ -> :empty end)

    assert {:ok, %{job_id: ^job, status: :pending}} =
             Experiments.enqueue_freeze(id, "before", nil)

    receive_barrier({:experiments_changed, ^id})

    assert {:ok,
            %{
              snapshots: [%{"revision" => 1}],
              freeze_jobs: %{"before" => %{job_id: ^job, status: :frozen}}
            }} = Experiments.freeze_detail(id)
  end

  test "queued freeze persists a 14-day capture within its separate evaluation budget", %{ctx: ctx} do
    finish = ctx.clock
    first = DateTime.add(finish, -14, :day)

    events =
      for day <- 0..13, {topic, hour} <- [{"job.started", 1}, {"job.finished", 2}] do
        at = first |> DateTime.add(day, :day) |> DateTime.add(hour, :hour)
        event("job-#{day}", topic, DateTime.to_iso8601(at))
      end

    events
    |> Enum.group_by(&String.slice(&1.at, 0, 7))
    |> Enum.each(fn {month, rows} -> File.write!(Path.join(ctx.capture_root, "events-#{month}.ndjson"), Enum.map_join(rows, "\n", &Jason.encode!/1) <> "\n") end)

    File.write!(Path.join(ctx.capture_root, "coverage.json"), Jason.encode!(%{"app/latency" => DateTime.to_iso8601(first)}))
    attrs = put_in(attrs(), [:windows, :before, :start], DateTime.to_iso8601(first))
    assert {:ok, %{id: id}} = Experiments.create(attrs, freeze: false)
    stop_supervised!(Store)
    owner = self()

    evaluate = fn refs, window, context ->
      send(owner, {:evaluating, self()})

      receive do
        :release -> Evaluator.observations(refs, window, context)
      end
    end

    writer = start_supervised!({Store, catalog_context: Map.put(ctx, :evaluate, evaluate)})
    :ok = Experiments.subscribe()

    started = System.monotonic_time(:millisecond)
    assert {:ok, %{status: :pending}} = Experiments.enqueue_freeze(id, "before", nil)
    receive_barrier({:evaluating, evaluator})
    remaining = Process.read_timer(:sys.get_state(writer).evaluation.timer)
    elapsed = System.monotonic_time(:millisecond) - started
    budget = :timer.minutes(30)
    assert remaining in (budget - elapsed - 1)..budget

    assert {:ok, %{freeze_jobs: %{"before" => %{status: :pending, progress: %{stage: :evaluating_metrics}}}}} = Experiments.freeze_detail(id)

    send(evaluator, :release)
    receive_barrier({:experiments_changed, ^id})

    assert {:ok, %{freeze_jobs: %{"before" => %{status: :frozen, revision: 1, sha256: sha}}}} = Experiments.freeze_detail(id)
    assert {:ok, %{"sha256" => ^sha, "window" => window, "metrics" => %{"app/latency" => metric}}} = Snapshot.latest(id, "before")
    assert window == %{"start" => DateTime.to_iso8601(first), "end" => DateTime.to_iso8601(finish)}
    assert metric["coverage"]["state"] == "captured"
    assert Enum.map(metric["observations"], &{&1["unit_id"], &1["value"]}) == Enum.sort(for day <- 0..13, do: {"job-#{day}", 3_600_000})
  end

  test "amend refuses to reschedule after observations are frozen" do
    assert {:ok, %{id: id, design: design}} = Experiments.create(attrs(), freeze: false)
    assert {:ok, %{"window_name" => "after"}} = Experiments.freeze(id, "after")

    assert {:error, :after_evidence_exists} =
             Experiments.amend_change_at(id, "2026-10-04T00:00:00Z")

    assert {:ok, %{spec: %{"design" => ^design}}} = Experiments.fetch(id)
  end
end
