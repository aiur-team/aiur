defmodule Aiur.Ownership.MigrationTest do
  use ExUnit.Case, async: true

  import ExUnit.CaptureIO

  alias Aiur.Ownership.{MigrateCLI, Migration}

  @pc %{gateway_id: "aaaaaaaaaaaaaaaaaaaaaaaaaa", gateway_label: "PC", daemon_key: "pc-core"}
  @nuc %{gateway_id: "bbbbbbbbbbbbbbbbbbbbbbbbbb", gateway_label: "Nook", daemon_key: "nuc-core"}
  @map %{"agent" => @pc, "nuc" => @nuc}

  defp t(n, labels, owner \\ nil), do: %{ticket: to_string(n), labels: labels, owner: owner}
  defp owner(target, state \\ "owned"), do: Map.put(target, :state, state)

  test "plan maps labels to claim, claim, ambiguous, skip" do
    tickets = [t(1, ["agent:todo"]), t(2, ["nuc:in-progress"]), t(3, ["agent:todo", "nuc:done"]), t(4, [])]

    assert Migration.plan(tickets, @map) == [
             {:claim, "1", @pc},
             {:claim, "2", @nuc},
             {:ambiguous, "3", ["agent", "nuc"]},
             {:skip, "4", :no_state_label}
           ]
  end

  test "non-state, unmapped and parked labels never claim; case and spaces are tolerated" do
    tickets = [t(1, ["agent:parked", "nuc:parked"]), t(2, ["agent:queued", "agent:merge-queued"]), t(3, ["human:todo"]), t(4, [" Agent:Todo "])]

    assert Migration.plan(tickets, @map) ==
             [{:skip, "1", :no_state_label}, {:skip, "2", :no_state_label}, {:skip, "3", :no_state_label}, {:claim, "4", @pc}]
  end

  test "existing records must match the gateway and daemon; released records are claimable" do
    tickets = [
      t(1, ["agent:todo"], owner(@pc)),
      t(2, ["agent:todo"], owner(@pc, "released")),
      t(3, ["agent:todo"], owner(@nuc)),
      t(4, ["agent:todo"], owner(%{@pc | daemon_key: "other"}))
    ]

    pc_id = @pc.gateway_id
    pc_owner = "#{pc_id}/pc-core"
    nuc_owner = "#{@nuc.gateway_id}/nuc-core"

    assert Migration.plan(tickets, @map) ==
             [
               {:already, "1", pc_id},
               {:claim, "2", @pc},
               {:conflict, "3", labelled: pc_owner, owner: nuc_owner},
               {:conflict, "4", labelled: pc_owner, owner: "#{pc_id}/other"}
             ]
  end

  defp cli_opts(extra) do
    test = self()

    Keyword.merge(
      [
        maps: ["agent=PC"],
        identity_fun: fn -> @pc end,
        list_fun: fn -> {:ok, [%{ticket: "1", labels: ["agent:todo"]}, %{ticket: "2", labels: ["agent:todo"]}, %{ticket: "3", labels: []}]} end,
        owners_fun: fn -> {:ok, [{"2", {:ok, %{record: owner(@pc)}}}]} end,
        claim_fun: fn ticket, gateway ->
          send(test, {:claim, ticket, gateway})
          {:won, :record}
        end,
        error_fun: fn m -> send(test, {:error, m}) end,
        repo: "o/r"
      ],
      extra
    )
  end

  test "an unreadable ownership record plans as unknown, never claim" do
    owners = fn -> {:ok, [{"1", {:unknown, {:undecodable, :bad}}}, {"2", {:ok, %{record: owner(@pc)}}}]} end

    out = capture_io(fn -> assert 0 == MigrateCLI.run(cli_opts(owners_fun: owners, json: true)) end)
    assert %{"claim" => 0, "unknown" => 1, "already" => 1} = Jason.decode!(out)
    refute_received {:claim, _, _}
  end

  test "dry run performs no claims" do
    out = capture_io(fn -> assert MigrateCLI.run(cli_opts([])) == 0 end)
    refute_received {:claim, _, _}
    assert out =~ "1 claim, 1 already"
    assert out =~ "writes: 0"
  end

  test "unmatched maps use the CLI diagnostic channel while stdout stays JSON in dry run and apply" do
    for apply? <- [false, true] do
      opts =
        cli_opts(
          maps: [" PC =PC", "nuc=PC", "zz=PC"],
          list_fun: fn -> {:ok, [t(1, [" Pc:Todo ", "nuc:parked"])]} end,
          json: true,
          apply: apply?
        )

      out = capture_io(fn -> assert MigrateCLI.run(opts) == 0 end)
      writes = if apply?, do: 1, else: 0
      assert %{"claim" => 1, "writes" => ^writes} = Jason.decode!(out)
      assert_received {:error, ~s(aiur: warning: --map prefix "nuc" matched no open ticket state labels)}
      assert_received {:error, ~s(aiur: warning: --map prefix "zz" matched no open ticket state labels)}
      refute_received {:error, _}
    end
  end

  test "--apply claims only unowned tickets and reports the write count; a re-run writes nothing" do
    out = capture_io(fn -> assert MigrateCLI.run(cli_opts(apply: true)) == 0 end)
    assert_received {:claim, "1", @pc}
    refute_received {:claim, _, _}
    assert out =~ "writes: 1"

    rerun = [owners_fun: fn -> {:ok, [{"1", {:ok, %{record: owner(@pc)}}}, {"2", {:ok, %{record: owner(@pc)}}}]} end]
    out = capture_io(fn -> assert MigrateCLI.run(cli_opts([apply: true] ++ rerun)) == 0 end)
    refute_received {:claim, _, _}
    assert out =~ "writes: 0"
  end

  test "an unknown claim outcome exits 75 and is not counted as a write" do
    out = capture_io(fn -> assert MigrateCLI.run(cli_opts(apply: true, claim_fun: fn _, _ -> {:unknown, :boom} end)) == 75 end)
    assert out =~ "writes: 0"
  end

  test "an unpinned peer gateway or missing --map is refused before any ticket read" do
    reader = fn -> flunk("must not read") end
    assert MigrateCLI.run(cli_opts(maps: ["nuc=Nook"], list_fun: reader, registry_fun: fn -> {:ok, %{peers: %{}, last_error: nil}} end)) == 64
    assert_received {:error, "aiur: unknown gateway" <> _}
    assert MigrateCLI.run(cli_opts(maps: [], list_fun: reader)) == 64
  end

  test "two mappings plan without writes and apply claims with each daemon's identity" do
    parent = self()
    now = DateTime.utc_now()

    opts =
      peer_opts(now)
      |> Keyword.merge(
        list_fun: fn -> {:ok, [t(1, ["pc:todo"]), t(2, ["nuc:ci-wait"]), t(3, ["pc:todo", "nuc:todo"])]} end,
        owners_fun: fn -> {:ok, []} end,
        json: true,
        ref_claim_fun: fn "o/r", ticket, claimant ->
          send(parent, {:ref_claim, ticket, Map.take(claimant, [:gateway_id, :gateway_label, :daemon_key])})
          {:won, :record}
        end
      )

    plan = capture_io(fn -> assert MigrateCLI.run(opts) == 0 end) |> Jason.decode!()
    assert %{"claim" => 2, "issues" => [%{"kind" => "ambiguous", "ticket" => "3"}], "writes" => 0} = plan
    refute_received {:ref_claim, _, _}

    applied = capture_io(fn -> assert MigrateCLI.run(Keyword.put(opts, :apply, true)) == 0 end) |> Jason.decode!()
    assert %{"writes" => 2} = applied
    assert_received {:ref_claim, "1", @pc}
    assert_received {:ref_claim, "2", @nuc}
    refute_received {:ref_claim, "3", _}
  end

  test "a stale observation or a daemon serving a different repo refuses before listing tickets" do
    now = DateTime.utc_now()

    for {at, projects} <- [{DateTime.add(now, -601, :second), ["o/r"]}, {now, ["other/repo"]}] do
      opts = peer_opts(now, at, projects) |> Keyword.put(:list_fun, fn -> flunk("must not list tickets") end)
      assert MigrateCLI.run(Keyword.put(opts, :apply, true)) == 64
      assert_received {:error, "aiur: unknown gateway" <> _}
    end
  end

  defp peer_opts(now), do: peer_opts(now, now, ["o/r"])

  defp peer_opts(now, at, projects) do
    nuc_id = @nuc.gateway_id
    pinned = %{name: "nuc", label: @nuc.gateway_label, gateway_id: nuc_id}

    cli_opts(
      maps: ["pc=#{@pc.gateway_id}", "nuc=#{nuc_id}"],
      now: now,
      registry_fun: fn -> {:ok, %{peers: %{"nuc" => pinned}, last_error: nil}} end,
      peer_fun: fn ^nuc_id ->
        %{gateway_id: nuc_id, label: pinned.label, daemon_key: @nuc.daemon_key, observed_at: at, projects: projects}
      end
    )
    |> Keyword.delete(:claim_fun)
  end
end
