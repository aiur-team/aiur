defmodule AiurWeb.Build.IndexReaderTest do
  use ExUnit.Case, async: true
  import Aiur.TestSupport.BuildHome.IndexParts
  alias AiurWeb.Build.{ConversationEvents, Freshness}
  alias AiurWeb.Build.IndexReader

  defmodule SlowOpenServer do
    use GenServer

    def start_link(parent), do: GenServer.start_link(__MODULE__, parent)
    def init(parent), do: {:ok, parent}

    def handle_cast(:block, parent) do
      send(parent, :open_read_blocked)
      Process.sleep(300)
      {:noreply, parent}
    end

    def handle_call(:snapshot, _from, parent), do: {:reply, %Aiur.OpenTicketSource.Snapshot{}, parent}
  end

  defmodule UnpublishedFleetServer do
    use GenServer

    def start_link(snapshot), do: GenServer.start_link(__MODULE__, snapshot)
    def init(snapshot), do: {:ok, snapshot}
    def handle_call(:fleet_view, _from, snapshot), do: {:reply, snapshot, snapshot}
  end

  defmodule OpenTicketServer do
    use GenServer

    def start_link(snapshot), do: GenServer.start_link(__MODULE__, snapshot)
    def init(snapshot), do: {:ok, snapshot}
    def handle_call(:snapshot, _from, snapshot), do: {:reply, snapshot, snapshot}
  end

  test "index reader includes configured workstream metadata for catalogue projection" do
    metadata = %{"workstreams" => [%{"id" => "queue", "title" => "Build queue", "icon" => "queue-list", "summary" => "Queue work", "wave" => 1}]}
    read = IndexReader.read(:all, parts(), pack_metadata_fun: fn -> metadata end)

    assert read.pack_metadata == metadata
    assert read.pack_metadata["workstreams"] |> hd() |> Map.fetch!("wave") == 1
  end

  test "first cold index read projects an adopted running agent from the orchestrator snapshot" do
    {:ok, identity} =
      Aiur.TrackerIdentity.from_github(%{"node_id" => "I_kwDOExample12", "number" => 12}, {"aiur-team", "aiur"}, {"aiur-team", "aiur"})

    snapshot = %{
      statuses: [
        %{identifier: "12", tracker_identity: identity, work_state: :working, state: :running, open_decision_count: 2, waiting_reason: :waiting_for_human, runtime_seconds: 600},
        %{identifier: "13", tracker_identity: %{identity | identifier: "13", provider_id: "I_kwDOExample13"}, work_state: :working, state: :idle}
      ],
      running: [
        %{
          identifier: "12",
          started_at: DateTime.utc_now(),
          agent_family: :claude,
          resolved_model: "claude-opus-5-1",
          effort: :high,
          progress_percent: 64,
          progress_freshness: :fresh
        }
      ]
    }

    server = start_supervised!({UnpublishedFleetServer, snapshot})

    read =
      IndexReader.read(:all, parts(),
        repository_fun: fn -> {:ok, {"aiur-team", "aiur"}} end,
        units_fun: fn -> %{status: :empty, snapshot: %{rows: []}} end,
        orchestrator: server,
        running_rows_fun: &Freshness.read_running_rows/1,
        pr_lookup: fn "12" -> %{pr_number: 88, stage: nil, closed_unmerged?: false} end
      )

    assert Map.has_key?(read.now.rows, "12")
    refute Map.has_key?(read.now.rows, "13")
    assert {:ok, index} = assemble(read)
    assert index.sources.agents.state == "ok"
    assert index.all["12"].sec == "now"
    assert index.all["12"].agent.state == "paused-decision"
    assert index.all["12"].start != nil
    assert index.all["12"].agent.model == "claude"
    assert index.all["12"].agent.name == "Claude"
    assert index.all["12"].agent.effort == "high"
    assert index.all["12"].pct == 64
    assert index.all["12"].pr == %{num: 88, state: "open", ci: nil}

    events = ConversationEvents.current_facts(index.all["12"], %{})
    assert [%{ev: "pr", label: "Opened PR #88"}] = events.tail
  end

  test "catalogue running rows carry draft PR facts into the build index" do
    {:ok, identity} =
      Aiur.TrackerIdentity.from_github(%{"node_id" => "I_kwDOExample22", "number" => 22}, {"aiur-team", "aiur"}, {"aiur-team", "aiur"})

    catalog = %{
      status: :ready,
      snapshot: %{
        rows: [
          %{
            identity: identity,
            terminal?: false,
            replacement_boundary?: false,
            runtime: %{bucket: :running, work_state: :working},
            reasons: %{},
            open_command_count: 0
          }
        ]
      }
    }

    read =
      IndexReader.read(:all, parts(),
        repository_fun: fn -> {:ok, {"aiur-team", "aiur"}} end,
        units_fun: fn -> catalog end,
        pr_lookup: fn "22" -> %{pr_number: 90, stage: nil, closed_unmerged?: false} end
      )

    assert read.now.rows["22"].pr == %{num: 90, state: "open", ci: nil}
    assert {:ok, index} = assemble(read)
    assert index.all["22"].pr == %{num: 90, state: "open", ci: nil}
    assert [%{label: "Opened PR #90"}] = ConversationEvents.current_facts(index.all["22"], %{}).tail
  end

  test "merged, closed and missing PR facts are excluded from running rows" do
    {:ok, identity} =
      Aiur.TrackerIdentity.from_github(%{"node_id" => "I_kwDOExample23", "number" => 23}, {"aiur-team", "aiur"}, {"aiur-team", "aiur"})

    snapshot = %{
      statuses: [%{identifier: "23", tracker_identity: identity, work_state: :working, state: :running}],
      running: [%{identifier: "23", started_at: DateTime.utc_now()}]
    }

    server = start_supervised!({UnpublishedFleetServer, snapshot})

    for pr_fact <- [
          %{pr_number: 91, stage: :pr_merged, closed_unmerged?: false},
          %{pr_number: 92, stage: nil, closed_unmerged?: true},
          nil
        ] do
      read =
        IndexReader.read(:all, parts(),
          repository_fun: fn -> {:ok, {"aiur-team", "aiur"}} end,
          units_fun: fn -> %{status: :empty, snapshot: %{rows: []}} end,
          orchestrator: server,
          running_rows_fun: &Freshness.read_running_rows/1,
          pr_lookup: fn "23" -> pr_fact end
        )

      assert read.now.rows["23"].pr == nil
      assert ConversationEvents.current_facts(read.now.rows["23"], %{}).tail == []
    end
  end

  test "queued todo ticket without a live agent stays out of the running band" do
    {:ok, identity} =
      Aiur.TrackerIdentity.from_github(%{"node_id" => "I_kwDOExample20", "number" => 20}, {"aiur-team", "aiur"}, {"aiur-team", "aiur"})

    open_server =
      start_supervised!(
        {OpenTicketServer,
         %Aiur.OpenTicketSource.Snapshot{
           status: :available,
           observed_at: DateTime.utc_now(),
           tickets: [%{identifier: "20", title: "Queued ticket", labels: ["agent:todo", "agent:queued"], created_at: DateTime.utc_now()}]
         }}
      )

    read =
      IndexReader.read(:all, parts(),
        repository_fun: fn -> {:ok, {"aiur-team", "aiur"}} end,
        units_fun: fn ->
          %{
            status: :ready,
            snapshot: %{
              rows: [
                %{
                  identity: identity,
                  terminal?: false,
                  replacement_boundary?: false,
                  runtime: %{bucket: :running, work_state: :starting},
                  reasons: %{},
                  open_command_count: 0,
                  lifecycle_status: "deferred",
                  capacity_reason: "waiting: no authorized source: codex limited (exhausted, age unknown)",
                  dispatch_wait: %{kind: :dependency, owner: "Blocker ticket", since: nil, release: "The blocker merges"}
                }
              ]
            }
          }
        end,
        running_rows_fun: &Freshness.read_running_rows/1,
        open_server: open_server
      )

    assert read.now.rows == %{}
    assert [%{id: "20", status: "queued"} = row] = read.planned.rows
    # The capacity hold's waiting text reaches the queued row on the dashboard (#7892).
    assert row.cue.capacity == "waiting: no authorized source: codex limited (exhausted, age unknown)"
    assert {:ok, index} = assemble(read)
    assert index.all["20"].sec == "plan"
    assert index.all["20"].status == "queued"
    assert index.all["20"].dispatch_wait == "dependency · Blocker ticket · since unknown · release: The blocker merges"
    refute Map.has_key?(index.all["20"], :remaining_work)
  end

  test "a cold Units projection uses the current fleet deferral on the planned row" do
    repo = {"aiur-team", "aiur"}
    {:ok, identity} = Aiur.TrackerIdentity.from_github(%{"node_id" => "I_cold_units", "number" => 22}, repo, repo)

    open = %Aiur.OpenTicketSource.Snapshot{
      status: :available,
      observed_at: DateTime.utc_now(),
      tickets: [%{identifier: "22", title: "Held ticket", labels: ["agent:todo"], created_at: DateTime.utc_now()}]
    }

    open_server = start_supervised!({OpenTicketServer, open})
    wait = %{kind: :decision, reason: :blocked_on_decision, owner: "Command recipient", since: nil, release: "Answer the blocking Command"}
    status = %{identifier: "22", tracker_identity: identity, state: :idle, lifecycle_status: "deferred", dispatch_wait: wait}

    opts = [
      repository_fun: fn -> {:ok, repo} end,
      units_fun: fn -> %{status: :unavailable} end,
      running_rows_fun: fn _opts -> {:ok, %{statuses: [status], running: []}} end,
      open_server: open_server
    ]

    read = IndexReader.read(:all, parts(), opts)

    assert {:ok, index} = assemble(read)
    assert index.all["22"].dispatch_wait == "decision · Command recipient · since unknown · release: Answer the blocking Command"
    assert index.all["22"].lifecycle_status == "deferred"
    assert index.all["22"].remaining_work == "deferred"

    cleared = Keyword.put(opts, :running_rows_fun, fn _ -> {:ok, %{statuses: [], running: []}} end)
    assert {:ok, index} = assemble(IndexReader.read(MapSet.new([:now]), read, cleared))
    assert index.all["22"].lifecycle_status == "open"
    refute Map.has_key?(index.all["22"], :remaining_work)
    refute Map.has_key?(index.all["22"], :dispatch_wait)
  end

  test "retry status without an allocated running record stays out of the running band" do
    {:ok, identity} =
      Aiur.TrackerIdentity.from_github(%{"node_id" => "I_kwDOExample21", "number" => 21}, {"aiur-team", "aiur"}, {"aiur-team", "aiur"})

    snapshot = %{
      statuses: [%{identifier: "21", tracker_identity: identity, state: :paused, work_state: :retrying}],
      running: []
    }

    server = start_supervised!({UnpublishedFleetServer, snapshot})

    read =
      IndexReader.read(:all, parts(),
        repository_fun: fn -> {:ok, {"aiur-team", "aiur"}} end,
        units_fun: fn -> %{status: :empty, snapshot: %{rows: []}} end,
        orchestrator: server,
        running_rows_fun: &Freshness.read_running_rows/1
      )

    assert read.now.rows == %{}
  end

  test "unavailable running snapshot is a typed unavailable source" do
    read = IndexReader.read(:all, parts(), running_rows_fun: fn _opts -> {:error, :unavailable} end)

    assert read.now == {:error, :running_snapshot_unavailable}
    assert {:ok, index} = assemble(read)
    assert index.sources.agents.state == "unavailable"
    assert index.sources.agents.reason == "read_failed"
  end

  test "timed out running snapshot remains a typed read error" do
    read = IndexReader.read(:all, parts(), running_rows_fun: fn _opts -> {:error, :timeout} end)

    assert read.now == {:error, :running_snapshot_timeout}
    assert {:ok, index} = assemble(read)
    assert index.sources.agents.state == "unavailable"
  end

  test "running row read failure is isolated from other index parts" do
    read =
      IndexReader.read(MapSet.new([:now]), parts(),
        units_fun: fn -> raise "unavailable" end,
        pack_loader: fn -> [] end
      )

    assert read.now == {:error, :read_failed}
    assert read.open.status == :available
  end

  test "pack manifests are read as a safe reader part and retained on unrelated diffs" do
    parent = self()
    packs = [%{root_number: 99, tickets: []}]

    read =
      IndexReader.read(:all, parts(),
        pack_loader: fn ->
          send(parent, :packs_loaded)
          packs
        end
      )

    assert_receive :packs_loaded, 100
    assert read.feature_packs == packs

    cached = IndexReader.read(MapSet.new([:now]), read, pack_loader: fn -> flunk("unrelated diff reread packs") end)
    assert cached.feature_packs == packs
  end

  test "pack manifest reader failure is isolated as unavailable" do
    parent = self()

    log =
      ExUnit.CaptureLog.capture_log(fn ->
        read =
          IndexReader.read(:all, parts(),
            pack_loader: fn ->
              send(parent, :pack_read)
              raise "unavailable"
            end
          )

        assert read.feature_packs == {:error, :read_failed}
      end)

    assert_receive :pack_read, 100
    assert log =~ "build_index part=packs read_failed="
  end

  test "cached open and queue facts keep every open id with no duplicate history read" do
    p = parts() |> put_in([:open, Access.key(:tickets)], [open(50, ["agent:todo"]), open(51, ["agent:human-review"]), open(53)])
    read = IndexReader.read(MapSet.new(~w(planned not_queued)a), p, [])
    assert {:ok, index} = assemble(read)
    assert Enum.sort(Map.keys(index.all)) == ~w(50 51 53)
    assert index.all["50"].sec == "plan"
    assert index.all["51"].sec == "nq" and index.all["53"].sec == "nq"
  end

  test "an open snapshot timeout keeps other timeline rows and names the degraded source" do
    server = start_supervised!({SlowOpenServer, self()})
    GenServer.cast(server, :block)
    assert_receive :open_read_blocked, 1_000

    previous = parts([row(40)]) |> put_in([:now, :rows], %{"41" => now_row(41)})

    read =
      IndexReader.read(MapSet.new(~w(open planned not_queued)a), previous,
        open_server: server,
        open_timeout: 5
      )

    assert read.open == {:error, :timeout}
    assert {:ok, index} = assemble(read)
    assert Map.has_key?(index.all, "40")
    assert Map.has_key?(index.all, "41")
    assert index.sources.open_tickets.reason == "open_tickets_timeout"
  end
end
