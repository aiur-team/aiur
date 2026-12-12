defmodule Aiur.Gateway.FleetShareTest do
  use Aiur.TestSupport, async: false

  alias Aiur.BuildQueue.Hints
  alias Aiur.Gateway.{Capacity, FleetShares, PlacementCache, RepoSnapshot, SnapshotCache}
  alias Aiur.Issue
  alias Aiur.Orchestrator.{DispatchPolicy, ReworkDispatchClaim, SnapshotPublisher, SnapshotStore, State, StatusReport, TrackerTasks}
  alias Aiur.Orchestrator.QueueShare, as: Share
  alias Aiur.Orchestrator.SnapshotCache, as: OrchestratorCache
  alias Aiur.Project
  alias Aiur.Project.{Context, Table}

  defp broker(clock, priorities \\ %{"a" => 0, "b" => 1}) do
    start_supervised!({Capacity, name: nil, private_table: true, projects: %{"a" => nil, "b" => nil}, ceiling: 1, priorities: priorities, clock: fn -> :atomics.get(clock, 1) end})
  end

  defp demand(server) do
    assert :ok = Capacity.report_to(server, "a", 1, 1, true, 10_000)
    assert :ok = Capacity.report_to(server, "b", 1, 1, true, 10_000)
  end

  test "a remote holder counts against its initiative when a local slot opens" do
    clock = :atomics.new(1, signed: true)
    server = broker(clock)
    demand(server)
    assert :ok = Capacity.report_peers(server, %{"peer" => %{until: 1_000, groups: %{"a" => 1}}})
    assert {:error, :yielded} = Capacity.acquire_from(server, "a", "local-a")
    assert :ok = Capacity.acquire_from(server, "b", "local-b")
  end

  test "remote slot time remains part of fair service after a peer releases it" do
    clock = :atomics.new(1, signed: true)
    server = broker(clock)
    demand(server)
    assert :ok = Capacity.report_peers(server, %{"peer" => %{until: 1_000, groups: %{"a" => 1}}})
    :atomics.put(clock, 1, 500)
    assert :ok = Capacity.report_peers(server, %{})
    assert {:error, :yielded} = Capacity.acquire_from(server, "a", "local-a")
    assert :ok = Capacity.acquire_from(server, "b", "local-b")
  end

  test "a stale peer accrues no service after its own deadline" do
    clock = :atomics.new(1, signed: true)
    server = broker(clock, %{"a" => 1, "b" => 0})
    demand(server)
    peers = %{"older" => %{until: 100, groups: %{"a" => 1}}, "newer" => %{until: 1_000, groups: %{"b" => 1}}}
    assert :ok = Capacity.report_peers(server, peers)
    :atomics.put(clock, 1, 500)
    assert :ok = Capacity.report_peers(server, %{})
    assert :ok = Capacity.acquire_from(server, "a", "local-a")
  end

  test "an older observation cannot restore a peer after a newer release" do
    clock = :atomics.new(1, signed: true)
    server = broker(clock)
    demand(server)
    peer = %{"peer" => %{until: 1_000, groups: %{"a" => 1}}}
    assert :ok = Capacity.report_peers(server, peer, 10)
    assert :ok = Capacity.report_peers(server, %{}, 30)
    assert :ok = Capacity.report_peers(server, peer, 20)
    assert :ok = Capacity.acquire_from(server, "a", "local-a")
  end

  test "a yielded rework claim remains eligible demand during a recount" do
    settings = Aiur.Config.settings!() |> put_in([Access.key(:tracker), Access.key(:active_states)], ["todo", "in-progress", "rework"])
    Process.put({Aiur.Config.SettingsSnapshot, :settings}, {Context.current_id(), {:ok, settings}})
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil})
    now = System.system_time(:millisecond)
    set = fn id, rank -> %{id: id, rank: rank, effort_weight: 1, held: false, unfinished: true, active: false, startable: true, unknown: false, observed_at_ms: now} end
    Hints.publish_sets(%{sets: [set.("q-a", 0), set.("q-b", 1)], members: %{"1" => %{set_id: "q-a"}, "2" => %{set_id: "q-b"}}, max_age_ms: 120_000})
    a = %Issue{id: "1", identifier: "1", title: "rework", state: "rework", selected_backend: "codex"}
    b = %{a | id: "2", identifier: "2", state: "todo"}
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1, claimed: MapSet.new(["1"])}
    assert :dispatch = DispatchPolicy.dispatch_candidate_decision(a, %{state | claimed: MapSet.new()})
    opts = [share_recount_ids: MapSet.new(["1"]), fleet_fun: fn _, _ -> {:ok, %{"peer" => %{until: System.monotonic_time(:millisecond) + 30_000, groups: %{"q-b" => 1}}}} end]
    Share.report(state, [a, b], opts)
    assert {:error, :queue_share_yielded} = Share.acquire(b, state, opts)
    assert :ok = Share.acquire(a, state, opts)
  end

  test "the broker refreshes peer service between local dispatch polls" do
    clock = :atomics.new(1, signed: true)
    parent = self()

    refresh = fn ->
      now = :atomics.get(clock, 1)
      send(parent, {:refresh, now})
      {:ok, %{"peer" => %{until: now + 100, groups: %{"a" => 1}}}}
    end

    server =
      start_supervised!({Capacity, name: nil, private_table: true, projects: %{"a" => nil, "b" => nil}, ceiling: 1, clock: fn -> :atomics.get(clock, 1) end, peer_refresh: refresh, peer_interval: 10})

    assert_receive {:refresh, 0}, 1_000
    _ = :sys.get_state(server)
    demand(server)
    :atomics.put(clock, 1, 80)
    assert_receive {:refresh, 80}, 1_000
    _ = :sys.get_state(server)
    :atomics.put(clock, 1, 160)
    assert_receive {:refresh, 160}, 1_000
    assert :ok = Capacity.report_peers(server, %{})
    assert %{service: %{"a" => 160}} = :sys.get_state(server)
  end

  test "reading peer occupancy does not repeatedly rebuild a standalone gateway snapshot" do
    parent = self()
    ensure_task_supervisor()
    cache = :fleet_standalone_snapshot

    start_supervised!(
      {SnapshotCache,
       name: cache,
       entries: fn -> [] end,
       local: fn ->
         send(parent, :built)
         %{gateway_id: "local", projects: []}
       end,
       interval: 60_000}
    )

    assert_receive :built, 1_000
    assert [] = SnapshotCache.peers(cache)
    assert %{demand: false} = :sys.get_state(cache)
    send(cache, :refresh)
    assert %{demand: false} = :sys.get_state(cache)
    refute_received :built
  end

  test "gateway snapshots advertise compact current holders including rework claims" do
    if is_nil(Process.whereis(Aiur.ProjectRegistry)), do: start_supervised!({Registry, keys: :unique, name: Aiur.ProjectRegistry})
    project = %Project{id: "o/fleet", repo: "o/fleet", config_path: "/tmp/none", state_root: "/tmp/none"}
    Context.put(project)
    on_exit(fn -> Table.drop(project.id) end)
    start_supervised!(%{id: :fleet_orchestrator_cache, start: {__MODULE__, :start_project_cache, [project]}})
    server = Project.name(Aiur.Orchestrator)
    start_supervised!(%{id: :fleet_test_orchestrator, start: {Agent, :start_link, [fn -> :ok end, [name: server]]}})
    generation = SnapshotStore.begin_generation(server)
    issue = %Issue{id: "1", identifier: "1", state: "in-progress"}
    ref = make_ref()

    state = %State{
      running: %{"1" => %{pid: self(), issue: issue}, "pr-123" => %{pid: self(), issue: %{issue | id: "pr-123", identifier: "pr-123"}}},
      tracker_tasks: %{ref => %{key: {:rework_claim, "2"}, private: fn -> :unused end}}
    }

    source = StatusReport.snapshot_input(state)
    assert source.tracker_tasks == %{ref => %{key: {:rework_claim, "2"}}}
    now = DateTime.add(DateTime.utc_now(), -31, :second)
    cached = %{generation: generation, snapshot: %{globally_paused: false}, source_state: source, observed_at: now, observed_at_ms: System.monotonic_time(:millisecond) - 31_000}
    assert OrchestratorCache.put(server, cached)
    assert %{"holders" => holders, "observed_at_ms" => observed} = FleetShares.local_usage()
    assert Enum.sort(holders) == ["1", "2", "pr-123"]
    assert observed == DateTime.to_unix(now, :millisecond)
    assert %{initiative_usage: %{"holders" => ^holders}} = RepoSnapshot.read_project("o/fleet")
    age = SnapshotStore.stale_age_ceiling_ms() + 1_000
    assert OrchestratorCache.put(server, %{cached | observed_at: DateTime.add(DateTime.utc_now(), -age, :millisecond), observed_at_ms: System.monotonic_time(:millisecond) - age})
    assert FleetShares.local_usage() == nil
    SnapshotStore.discard(server)
  end

  test "an in-flight rework reservation is published and replaced by the worker" do
    if is_nil(Process.whereis(Aiur.ProjectRegistry)), do: start_supervised!({Registry, keys: :unique, name: Aiur.ProjectRegistry})
    project = %Project{id: "o/rework", repo: "o/rework", config_path: "/tmp/none", state_root: "/tmp/none"}
    Context.put(project)
    on_exit(fn -> Table.drop(project.id) end)
    start_supervised!(%{id: :fleet_snapshot_publisher, start: {__MODULE__, :start_project_publisher, [project]}})
    issue = %Issue{id: "2", identifier: "2", state: "rework"}
    ref = make_ref()
    task = %{key: {:rework_claim, "2"}, apply: [], timer: nil}
    state = %State{snapshot_key: self(), snapshot_generation: make_ref(), tracker_tasks: %{ref => task}, snapshot_ready?: true}
    dispatch = fn current -> %{current | running: %{"2" => %{pid: self(), issue: issue}}} end
    pending = ReworkDispatchClaim.dispatch(state, issue, nil, dispatch, fn current, _ -> current end, fn _, _ -> :same end)
    assert [{_, _, _, projected}] = :ets.lookup(Table.ref(SnapshotPublisher), self())
    assert Map.has_key?(projected.tracker_tasks, ref)
    assert {:handled, _done} = TrackerTasks.result(pending, ref, :ok)
    assert [{_, _, _, projected}] = :ets.lookup(Table.ref(SnapshotPublisher), self())
    assert projected.tracker_tasks == %{}
    assert Map.has_key?(projected.running, "2")

    retained = :ets.lookup(Table.ref(SnapshotPublisher), self())

    for unavailable <- [%{state | candidate_snapshot_fresh?: false}, %{state | snapshot_ready?: false}] do
      ReworkDispatchClaim.dispatch(unavailable, issue, nil, dispatch, fn current, _ -> current end, fn _, _ -> :same end)
      assert ^retained = :ets.lookup(Table.ref(SnapshotPublisher), self())
    end
  end

  test "a cold peer policy permits local work and applies occupancy after it completes" do
    parent = self()
    ensure_task_supervisor()
    gateway_cache = :fleet_gateways_test
    entry = %{"gateway_id" => "peer-gateway", "label" => "peer"}
    now = System.system_time(:millisecond)
    clock = :atomics.new(1, signed: true)
    :atomics.put(clock, 1, now - 1_000)
    snapshot = %{"gateway_id" => "peer-gateway", "projects" => [%{"repo" => "o/repo", "initiative_usage" => %{"holders" => ["1", "9"], "observed_at_ms" => now, "valid_until_ms" => now + 120_000}}]}

    cache_pid =
      start_supervised!(
        {SnapshotCache,
         name: gateway_cache,
         entries: fn -> [{"peer", entry}] end,
         local: fn -> %{gateway_id: "local-gateway", projects: []} end,
         fetch: fn _, _ ->
           send(parent, {:fetch, self()})
           receive do: ({:deliver, body} -> {:ok, body, "etag"})
         end,
         clock: fn -> :atomics.get(clock, 1) end,
         interval: 60_000}
      )

    deliver_snapshot(cache_pid, snapshot)

    task_supervisor = start_supervised!({Task.Supervisor, name: :fleet_share_test_tasks})

    policy = fn args ->
      send(parent, {:policy, self()})
      receive do: (:run -> :ok)
      {out, 0} = System.cmd(Application.app_dir(:aiur, "priv/fleet-share-policy"), args)
      {:ok, String.trim(out)}
    end

    cache = :fleet_share_test_cache
    policy_pid = start_supervised!({PlacementCache, name: cache, task_supervisor: task_supervisor, facts_fun: fn -> %{} end, fleet_policy_fun: policy})
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil})
    set = fn id, rank -> %{id: id, rank: rank, effort_weight: 1, held: false, unfinished: true, active: false, startable: true, unknown: false, observed_at_ms: System.system_time(:millisecond)} end
    hints = %{sets: [set.("q-a", 0), set.("q-b", 1)], members: %{"1" => %{set_id: "q-a"}, "2" => %{set_id: "q-b"}}, max_age_ms: 120_000}
    Hints.publish_sets(hints)
    a = %Issue{id: "1", identifier: "1", title: "ready", state: "todo", selected_backend: "codex"}
    b = %{a | id: "2", identifier: "2"}
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1}
    opts = [cache: cache, gateway_cache: gateway_cache, repo: "o/repo", gateway_id: "local-gateway"]
    Share.report(state, [a, b], opts)
    assert_receive {:policy, task}, 1_000
    assert :ok = Share.acquire(a, state, opts)
    assert :ok = Share.sync(state)
    :erlang.trace(policy_pid, true, [:receive])
    send(task, :run)
    assert_receive {:trace, ^policy_pid, :receive, {ref, {:ok, output}}} when is_reference(ref) and is_binary(output), 5_000
    _ = :sys.get_state(policy_pid)
    assert {:ok, peers} = FleetShares.remote(hints, opts)
    assert [%{groups: %{"q-a" => 1, "unlisted" => 1}}] = Map.values(peers)
    assert {:error, :queue_share_yielded} = Share.acquire(a, state, opts)
    assert :ok = Share.acquire(b, state, opts)
    :erlang.trace(policy_pid, false, [:receive])

    # A newer transport observation of the same holders must reuse the policy result.
    :atomics.put(clock, 1, now)
    send(cache_pid, :refresh)
    deliver_snapshot(cache_pid, snapshot)
    assert {:ok, refreshed} = FleetShares.remote(hints, opts)
    assert [%{groups: %{"q-a" => 1, "unlisted" => 1}}] = Map.values(refreshed)
    refute_received {:policy, _}

    # A reachable peer's old source observation cannot keep reserving capacity.
    stale = snapshot |> put_in(["projects", Access.at(0), "initiative_usage", "observed_at_ms"], now - 120_000) |> put_in(["projects", Access.at(0), "initiative_usage", "valid_until_ms"], now - 1)
    send(cache_pid, :refresh)
    deliver_snapshot(cache_pid, stale)
    assert {:ok, %{}} = FleetShares.remote(hints, opts)
  end

  defp deliver_snapshot(cache_pid, snapshot) do
    assert_receive {:fetch, fetcher}, 1_000
    :erlang.trace(cache_pid, true, [:receive])
    send(fetcher, {:deliver, snapshot})
    assert_receive {:trace, ^cache_pid, :receive, {ref, {:ok, %{"gateway_id" => "peer-gateway"}, "etag"}}} when is_reference(ref), 1_000
    _ = :sys.get_state(cache_pid)
    :erlang.trace(cache_pid, false, [:receive])
  end

  defp ensure_task_supervisor do
    if is_nil(Process.whereis(Aiur.TaskSupervisor)), do: start_supervised!({Task.Supervisor, name: Aiur.TaskSupervisor})
  end

  def start_project_cache(project), do: Context.with_project(project, fn -> OrchestratorCache.start_link([]) end)
  def start_project_publisher(project), do: Context.with_project(project, fn -> SnapshotPublisher.start_link([]) end)
end
