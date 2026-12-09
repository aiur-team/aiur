defmodule Aiur.Ownership.LeaseGateTest do
  use ExUnit.Case, async: true

  alias Aiur.Ownership
  alias Aiur.Ownership.{Lease, LeaseGate, Record}

  @t0 ~U[2026-12-06 12:00:00Z]
  @pc %{gateway_id: String.duplicate("a", 26), gateway_label: "PC", daemon_key: "pc"}
  @nuc %{gateway_id: String.duplicate("b", 26), gateway_label: "NUC", daemon_key: "nuc"}
  @active MapSet.new(~w(todo in-progress rework))
  @terminal MapSet.new(~w(done cancelled))

  defp issue(labels) do
    %Aiur.Issue{
      id: "n-12",
      identifier: "12",
      title: "t",
      state: "todo",
      labels: labels,
      tracker_identity: %Aiur.TrackerIdentity{status: :joinable, kind: :github, owner: "o", repository: "r", provider_id: "n-12", identifier: "12", reason: nil}
    }
  end

  defp owned_by(owner, granted_at) do
    attrs = %{
      repo: "o/r",
      ticket: "12",
      state: "owned",
      gateway_id: owner.gateway_id,
      gateway_label: owner.gateway_label,
      daemon_key: owner.daemon_key,
      epoch: 1,
      previous_epoch: 0,
      actor: %{kind: "daemon", id: owner.daemon_key},
      reason: "dispatch",
      at: DateTime.to_iso8601(granted_at)
    }

    {:ok, record} = Record.new(Map.merge(attrs, Lease.grant(granted_at)))
    record
  end

  defp gate(issue, observed, extra) do
    parent = self()

    Ownership.ensure_owned(
      issue,
      [
        ownership_enabled: true,
        ownership_self: @pc,
        now: @t0,
        waiting_pass: false,
        legacy_owner_fun: &LeaseGate.legacy_owner(&1, "agent", @active, @terminal),
        ownership_read_fun: fn _, _, _ -> {:ok, Map.merge(%{oid: "c1", repository_id: "R"}, observed)} end,
        ownership_claim_fun: fn _, _, claimant, _ -> {:won, Map.merge(owned_by(claimant, @t0), %{reason: "dispatch"})} end,
        ownership_reclaim_fun: fn _, _, _, claimant, _ ->
          send(parent, {:reclaim, claimant.daemon_key})
          {:won, %{owned_by(claimant, @t0) | epoch: 2, previous_epoch: 1, reason: "reclaim"}}
        end,
        ownership_unlabel_fun: fn id, label -> send(parent, {:unlabel, id, label}) end,
        ownership_label_fun: fn _issue, slug -> send(parent, {:label, slug}) end
      ]
      |> Keyword.merge(extra)
    )
  end

  test "an expired lease held by another machine is reclaimed and relabelled" do
    expired = owned_by(@nuc, DateTime.add(@t0, -Lease.ttl_seconds(), :second))

    assert {:ok, %Record{daemon_key: "pc", epoch: 2, reason: "reclaim"}} = gate(issue(["agent:todo", "gateway:nuc"]), %{record: expired}, [])
    assert_received {:reclaim, "pc"}
    assert_received {:unlabel, "12", "gateway:nuc"}
    assert_received {:label, "pc"}
  end

  test "a live lease held by another machine declines without a write" do
    live = owned_by(@nuc, DateTime.add(@t0, -60, :second))

    assert {:declined, :not_owner, %Record{daemon_key: "nuc"}} = gate(issue(["agent:todo", "gateway:nuc"]), %{record: live}, [])
    refute_received {:reclaim, _}
  end

  test "a lost or unreadable reclaim declines" do
    expired = owned_by(@nuc, DateTime.add(@t0, -Lease.ttl_seconds(), :second))
    winner = %{owned_by(@nuc, @t0) | epoch: 2}

    assert {:declined, :not_owner, ^winner} =
             gate(issue(["agent:todo", "gateway:nuc"]), %{record: expired}, ownership_reclaim_fun: fn _, _, _, _, _ -> {:lost, winner} end)

    assert {:declined, :unknown, :rate_limited} =
             gate(issue(["agent:todo", "gateway:nuc"]), %{record: expired}, ownership_reclaim_fun: fn _, _, _, _, _ -> {:unknown, :rate_limited} end)
  end

  describe "our own lease at dispatch" do
    defp renew_fun(result) do
      parent = self()

      fn _, _, observed, opts ->
        send(parent, {:renew, observed.oid, opts[:now]})
        result
      end
    end

    test "an expired lease is renewed by compare-and-set before the run starts" do
      expired = owned_by(@pc, DateTime.add(@t0, -Lease.ttl_seconds(), :second))
      renewed = Map.merge(expired, Lease.grant(@t0))

      assert {:ok, ^renewed} = gate(issue(["agent:todo", "gateway:pc"]), %{record: expired}, ownership_heartbeat_fun: renew_fun({:won, renewed}))
      assert_received {:renew, "c1", @t0}
    end

    test "another machine that reclaimed it first wins; we do not run" do
      expired = owned_by(@pc, DateTime.add(@t0, -Lease.ttl_seconds(), :second))
      reclaimed = %{owned_by(@nuc, @t0) | epoch: 2, reason: "reclaim"}

      assert {:declined, :not_owner, ^reclaimed} =
               gate(issue(["agent:todo", "gateway:pc"]), %{record: expired}, ownership_heartbeat_fun: renew_fun({:lost, reclaimed}))
    end

    test "a live lease with more than half its TTL left needs no write" do
      live = owned_by(@pc, DateTime.add(@t0, -60, :second))
      assert {:ok, ^live} = gate(issue(["agent:todo", "gateway:pc"]), %{record: live}, ownership_heartbeat_fun: renew_fun({:unknown, :unused}))
      refute_received {:renew, _, _}
    end
  end

  describe "nuc:* compatibility alias (one release)" do
    test "another prefix's active state label holds a ticket with no lease" do
      assert {:declined, :not_owner, {:legacy_label, "nuc:in-progress"}} = gate(issue(["agent:todo", "nuc:in-progress"]), %{record: nil}, [])
    end

    test "a terminal or unknown foreign label does not hold the ticket" do
      assert {:ok, %Record{daemon_key: "pc"}} = gate(issue(["agent:todo", "nuc:done"]), %{record: nil}, [])
    end

    test "a lease beats the alias: an expired lease is reclaimed despite the label" do
      expired = owned_by(@nuc, DateTime.add(@t0, -2 * Lease.ttl_seconds(), :second))
      assert {:ok, %Record{reason: "reclaim"}} = gate(issue(["agent:todo", "nuc:in-progress", "gateway:nuc"]), %{record: expired}, [])
    end

    test "the human:todo intake marker is not another machine's claim" do
      assert {:ok, %Record{daemon_key: "pc"}} = gate(issue(["agent:rework", "Human:Todo", "priority:1"]), %{record: nil}, [])
    end

    test "with ownership off, no label ever declines as not_owner" do
      opts = [ownership_enabled: false, legacy_owner_fun: &LeaseGate.legacy_owner(&1, "agent", @active, @terminal)]

      for labels <- [["agent:todo", "nuc:in-progress"], ["agent:rework", "human:todo"], ["agent:todo", "gateway:nuc"], ["agent:todo"]] do
        assert Ownership.ensure_owned(issue(labels), opts) == :disabled
      end
    end
  end
end
