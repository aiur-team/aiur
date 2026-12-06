defmodule Aiur.Gateway.SnapshotCacheTest do
  use Aiur.TestSupport

  alias Aiur.BuildQueue.Model.Edge
  alias Aiur.Gateway.{ReconciledView, SnapshotCache}
  import Aiur.TwoProjectsCase, only: [eventually: 1]

  test "a hanging peer leaves the local view available and retains its own data with age after timeout" do
    parent = self()
    {:ok, clock} = Agent.start_link(fn -> 1_000 end)
    peer = %{"gateway_id" => "nook-id", "label" => "NUC"}
    edge = %Edge{prerequisite: "2", dependent: "3", source: :list}
    local = %{repo: "org/local", queue: %{queues: [%{edges: [edge], items: [%{rank: {1, 2}}]}]}}

    start_supervised!(
      {SnapshotCache,
       name: __MODULE__,
       entries: fn -> [{"nook", peer}] end,
       local: fn -> %{gateway_id: "local-id", projects: [local]} end,
       fetch: fn
         ^peer, nil ->
           {:ok, %{"gateway_id" => "nook-id", "projects" => [%{"repo" => "org/peer"}]}, "etag"}

         ^peer, "etag" ->
           send(parent, {:waiting_peer, self()})
           # Hang until the cache's deadline kills this fetch task.
           receive do: (:never_sent -> :ok)
       end,
       clock: fn -> Agent.get(clock, & &1) end,
       interval: 60_000,
       timeout: 1_000}
    )

    assert eventually(fn -> Enum.count(SnapshotCache.gateways(__MODULE__), &(&1.connectivity == "online")) == 2 end)
    Agent.update(clock, fn _ -> 241_000 end)
    send(__MODULE__, :refresh)
    assert_receive {:waiting_peer, peer_task}, 500

    assert [%{repo: "org/local", sources: [local_source]}, %{repo: "org/peer"}] = ReconciledView.build(SnapshotCache.gateways(__MODULE__), 241_000).projects
    assert [%{"edges" => [%{"prerequisite" => "2", "dependent" => "3"}], "items" => [%{"rank" => [1, 2]}]}] = local_source["queue"]["queues"]
    assert Process.alive?(peer_task)

    assert eventually(fn -> Enum.any?(SnapshotCache.gateways(__MODULE__), &(&1.id == "nook-id" and &1.connectivity == "unreachable")) end)
    view = ReconciledView.build(SnapshotCache.gateways(__MODULE__), 241_000)
    assert %{connectivity: "unreachable", age_ms: 240_000, label: "NUC"} = Enum.find(view.gateways, &(&1.id == "nook-id"))
    assert Enum.any?(view.projects, &(&1.repo == "org/peer"))
    refute Process.alive?(peer_task)
  end

  test "a failed local rebuild keeps the last good snapshot to serve peers, with one refresh timer" do
    {:ok, builds} = Agent.start_link(fn -> 0 end)

    start_supervised!(
      {SnapshotCache,
       name: __MODULE__,
       entries: fn -> [] end,
       local: fn ->
         if Agent.get_and_update(builds, &{&1, &1 + 1}) == 0, do: %{gateway_id: "local-id", projects: []}, else: raise("build failed")
       end,
       interval: 60_000}
    )

    assert eventually(fn -> match?(%{connectivity: "online", snapshot: %{}}, SnapshotCache.local(__MODULE__)) end)
    send(__MODULE__, :refresh)
    send(__MODULE__, :refresh)
    assert eventually(fn -> match?(%{connectivity: "unreachable", snapshot: %{"gateway_id" => "local-id"}, etag: "\"" <> _}, SnapshotCache.local(__MODULE__)) end)
    assert %{timer: timer} = :sys.get_state(__MODULE__)
    assert is_integer(Process.read_timer(timer))
  end
end
