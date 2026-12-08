defmodule Aiur.Orchestrator.SpendCap.SettlementTest do
  use ExUnit.Case, async: false

  alias Aiur.Orchestrator.SpendCap.{Record, Store}
  alias Aiur.Project.{Context, Table}
  alias Aiur.TestSupport.GroupedScopes, as: GS
  alias Aiur.TrackerIdentity

  setup do
    dir = Aiur.TestSupport.tmp_root!("spend-cap-settlement")
    File.mkdir_p!(dir)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)
    %{dir: dir}
  end

  test "a settled cap fences admission, refuses delete, and lifts only under a new reservation", %{dir: dir} do
    identity = GS.identity(5693)
    store = start_store(dir, identity)

    assert {:ok, %{"state" => "active", "reservation_id" => "res-1"}} = Store.reserve(store, identity, "2.00", "res-1")
    assert {:ok, settled} = Store.settle(store, "5693", "res-1")
    assert settled["state"] == "settled"
    assert settled["spent_amount"] == "0.75"
    assert settled["settled_at"] == "2026-12-08T10:00:00Z"
    assert Store.settle(store, "5693", "res-1") == {:ok, settled}

    assert Store.admission(store, identity) == {:skip, :spend_cap_settled}
    assert Store.delete(store, "5693") == {:error, :spend_cap_settled}
    assert Store.put(store, identity, "5.00") == {:error, :fresh_reservation_required}
    assert Store.reserve(store, identity, "5.00", "res-1") == {:error, :fresh_reservation_required}
    assert Store.admission(store, identity) == {:skip, :spend_cap_settled}

    assert {:ok, %{"state" => "active", "reservation_id" => "res-2", "settled_at" => nil}} = Store.reserve(store, identity, "5.00", "res-2")
    assert Store.admission(store, identity) == :allow
  end

  test "settlement survives a store restart", %{dir: dir} do
    identity = GS.identity(5693)
    first = start_store(dir, identity, :first)
    assert {:ok, _cap} = Store.reserve(first, identity, "2.00", "res-1")
    assert {:ok, %{"state" => "settled"}} = Store.settle(first, "5693", nil)
    stop_supervised!(:first)

    # Version 1 readers do not know the settled state, so they must refuse the file rather than quarantine it.
    assert Jason.decode!(File.read!(Path.join(dir, "ticket-spend-caps.json")))["version"] == 2

    second = start_store(dir, identity, :second)
    assert {:ok, %{"state" => "settled", "reservation_id" => "res-1"}} = Store.get(second, "5693")
    assert Store.admission(second, identity) == {:skip, :spend_cap_settled}
  end

  test "settle waits for the first running snapshot after a store start", %{dir: dir} do
    identity = GS.identity(5693)
    store = start_store(dir, identity, Store, false)
    assert {:ok, _cap} = Store.reserve(store, identity, "2.00", "res-1")
    assert Store.settle(store, "5693", "res-1") == {:error, :spend_cap_unavailable}

    send(store, {:running_changed, [%{status: :running, work_state: :completed, identifier: "5693", tracker_identity: identity}]})
    assert {:ok, %{"state" => "settled"}} = Store.settle(store, "5693", "res-1")
  end

  test "settle refuses a running turn, a stale reservation, and a missing cap", %{dir: dir} do
    identity = GS.identity(5693)
    store = start_store(dir, identity)
    assert {:ok, _cap} = Store.reserve(store, identity, "2.00", "res-1")

    assert Store.settle(store, "5693", "res-0") == {:error, :reservation_mismatch}
    assert Store.settle(store, "5694", nil) == {:error, :spend_cap_not_found}

    send(store, {:running_changed, [%{status: :running, work_state: :working, identifier: "5693", tracker_identity: identity}]})
    assert Store.settle(store, "5693", "res-1") == {:error, :agent_running}

    # An idle held conversation keeps its running entry with a deactivated work state.
    idle = [%{status: :running, work_state: :deactivated, identifier: "5693", tracker_identity: identity}]
    send(store, {:running_changed, idle})
    assert {:ok, %{"state" => "settled"}} = Store.settle(store, "5693", "res-1")
    send(store, {:running_changed, idle})
    assert {:ok, %{"state" => "settled"}} = Store.get(store, "5693")
    refute_received {:stopped, _identity, _reason}
  end

  test "a turn that starts on a settled ticket is stopped", %{dir: dir} do
    identity = GS.identity(5693)
    store = start_store(dir, identity)
    assert {:ok, _cap} = Store.reserve(store, identity, "2.00", "res-1")
    assert {:ok, _settled} = Store.settle(store, "5693", "res-1")
    refute_received {:stopped, _identity, _reason}

    send(store, {:running_changed, [%{status: :running, work_state: :working, identifier: "5693", tracker_identity: identity}]})
    assert_receive {:stopped, ^identity, :spend_cap_settled}, 1_000
  end

  test "dispatch admission reads a settled row as a fence" do
    project = Aiur.Project.from_machine_entry(%{repo: "fixture/cap-settled", config: "fixture.yml"}, "unused")
    repo = {"fixture", "cap-settled"}
    {:ok, identity} = TrackerIdentity.from_github(%{"node_id" => "I_settled", "number" => 42}, repo, repo)

    Context.with_project(project, fn ->
      table = Table.new(Aiur.Orchestrator.SpendCap.DispatchTable, [:set])
      :ets.insert(table, [{:health, :healthy}, {Record.key(identity), :settled}])
      assert Store.dispatch_admission(identity, table: :ets.new(:settled_outages, [:set])) == {:skip, :spend_cap_settled}
    end)
  end

  test "a settled record round-trips through persistence encoding" do
    record = %{Record.new!(GS.identity(5693), "2.00", ~U[2026-12-08 09:00:00Z]) | state: :settled, settled_at: ~U[2026-12-08 10:00:00Z], reservation_id: "res-1"}
    assert {:ok, decoded} = Record.decode(record |> Record.encode() |> Jason.encode!() |> Jason.decode!())
    assert %Record{state: :settled, settled_at: ~U[2026-12-08 10:00:00Z], reservation_id: "res-1"} = decoded
    assert Record.encode(decoded) == Record.encode(record)
    assert Record.decode(Record.encode(%{record | settled_at: nil}) |> Jason.encode!() |> Jason.decode!()) == :error
    assert Record.new(GS.identity(5693), "2.00", ~U[2026-12-08 09:00:00Z], "bad id") == {:error, :invalid_reservation_id}
  end

  defp start_store(dir, identity, id \\ Store, snapshot? \\ true) do
    owner = self()

    store =
      start_supervised!(
        {Store,
         name: nil,
         table: nil,
         state_dir: dir,
         repository: "its-everdred/aiur",
         subscribe_fun: fn -> :ok end,
         running_subscribe_fun: fn -> :ok end,
         filesystem_sync_fun: fn -> :ok end,
         usage_fun: fn ^identity -> usage("0.75") end,
         snapshot_fun: fn -> %{} end,
         project_fun: fn _snapshot, ^identity -> usage("0.75") end,
         now_fun: fn -> ~U[2026-12-08 10:00:00Z] end,
         stop_fun: fn stopped, reason ->
           send(owner, {:stopped, stopped, reason})
           :ok
         end,
         task_start_fun: fn run -> Task.start_link(run) end},
        id: id
      )

    if snapshot?, do: send(store, {:running_changed, []})
    store
  end

  defp usage(amount) do
    %{
      state: :known,
      authority: %{schema_version: 1, aggregate_generation: 3, source_position: 8, source_generation: 2, price_table_revision: "prices-v1"},
      api_equivalent_estimate: %{rollup: %{"USD" => Decimal.new(amount)}, coverage: %{status: :complete, known: 1, unknown: 0, reasons: []}}
    }
  end
end
