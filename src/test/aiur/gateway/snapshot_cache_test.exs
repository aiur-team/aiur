defmodule Aiur.Gateway.SnapshotCacheTest do
  use Aiur.TestSupport

  alias Aiur.BuildQueue.Model.Edge
  alias Aiur.Gateway.{ReconciledView, SnapshotCache}
  import Aiur.TwoProjectsCase, only: [eventually: 1]

  defmodule PeerStub do
    @moduledoc false
    import Plug.Conn

    def init(opts), do: opts

    def call(conn, opts) do
      send(opts[:test], {:request, get_req_header(conn, "authorization"), get_req_header(conn, "if-none-match")})
      body = Jason.encode!(%{contract: "aiur.gateway.snapshot", version: 1, gateway_id: "nook-id", projects: []})
      conn |> put_resp_content_type("application/json") |> send_resp(200, body)
    end
  end

  test "a hanging peer leaves the local view available and retains its own data with age after timeout" do
    parent = self()
    {:ok, clock} = Agent.start_link(fn -> 1_000 end)
    peer = %{"gateway_id" => "nook-id", "label" => "NUC"}
    edge = %Edge{prerequisite: "2", dependent: "3", source: :list}
    local = %{repo: "org/local", queue: %{queues: [%{edges: [edge], items: [%{rank: {1, 2}}]}]}}

    start_supervised!({SnapshotCache,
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
     timeout: 1_000})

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

  test "a peer answering with a different gateway id is an error, not unreachable" do
    {:ok, pid} = Bandit.start_link(plug: {PeerStub, test: self()}, port: 0, ip: :loopback, startup_log: false)
    {:ok, {_ip, port}} = ThousandIsland.listener_info(pid)
    path = Path.join(System.tmp_dir!(), "aiur-peer-read-#{Ecto.UUID.generate()}")
    File.write!(path, "test-peer-token\n", [:exclusive])
    File.chmod!(path, 0o600)
    on_exit(fn -> File.rm(path) end)

    # The stub answers as "nook-id"; the registry pinned another identity.
    peer = %{"url" => "http://127.0.0.1:#{port}", "token_file" => path, "gateway_id" => "pinned-id"}

    start_supervised!({SnapshotCache, name: __MODULE__, entries: fn -> [{"nook", peer}] end, local: fn -> %{gateway_id: "local-id", projects: []} end, interval: 60_000})

    assert_receive {:request, ["Bearer test-peer-token"], []}, 2_000
    assert eventually(fn -> Enum.any?(SnapshotCache.gateways(__MODULE__), &(&1.name == "nook" and &1.connectivity == "error")) end)
  end

  test "with no peers and no readers the local snapshot is not rebuilt on the timer" do
    parent = self()
    {:ok, clock} = Agent.start_link(fn -> 1_000 end)

    start_supervised!(
      {SnapshotCache,
       name: __MODULE__,
       entries: fn -> [] end,
       local: fn ->
         send(parent, :built)
         %{gateway_id: "local-id", projects: []}
       end,
       clock: fn -> Agent.get(clock, & &1) end,
       interval: 60_000}
    )

    assert_receive :built, 1_000
    # Read the table directly: SnapshotCache.local/1 would itself count as demand.
    assert eventually(fn -> match?([{:local, %{connectivity: "online"}}], :ets.lookup(__MODULE__, :local)) end)

    # The startup refresh counts as demanded; the next idle refresh builds nothing.
    send(__MODULE__, :refresh)
    send(__MODULE__, :refresh)
    assert %{jobs: jobs} = :sys.get_state(__MODULE__)
    assert jobs == %{}
    refute_received :built

    # A read of a snapshot older than one interval rebuilds it at once.
    Agent.update(clock, fn _ -> 61_000 end)
    assert %{snapshot: %{"gateway_id" => "local-id"}} = SnapshotCache.local(__MODULE__)
    assert_receive :built, 1_000
  end

  test "a failed local rebuild is marked error, keeps its last snapshot and keeps one refresh timer" do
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
    assert eventually(fn -> match?(%{connectivity: "error", snapshot: %{"gateway_id" => "local-id"}, etag: "\"" <> _}, SnapshotCache.local(__MODULE__)) end)
    assert %{timer: timer} = :sys.get_state(__MODULE__)
    assert is_integer(Process.read_timer(timer))
  end
end
