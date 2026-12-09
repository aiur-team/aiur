defmodule Aiur.Ownership.LeaseTest do
  use ExUnit.Case, async: true

  alias Aiur.Ownership.{Lease, LeaseGate, Record}

  @t0 ~U[2026-12-06 12:00:00Z]
  @ttl Lease.ttl_seconds()
  @pc %{gateway_id: String.duplicate("a", 26), gateway_label: "pc", daemon_key: "pc"}

  defp at(seconds), do: DateTime.add(@t0, seconds, :second)

  defp record(overrides \\ %{}) do
    attrs =
      Map.merge(
        %{
          repo: "o/r",
          ticket: "12",
          state: "owned",
          gateway_id: @pc.gateway_id,
          gateway_label: "pc",
          daemon_key: "pc",
          epoch: 3,
          previous_epoch: 2,
          actor: %{kind: "daemon", id: "pc"},
          reason: "dispatch",
          at: "2026-12-06T12:00:00Z"
        },
        Lease.grant(@t0)
      )

    {:ok, record} = Record.new(Map.merge(attrs, overrides))
    record
  end

  describe "fake clock" do
    test "a claim grants a lease that expires after the TTL" do
      assert Lease.grant(@t0) == %{heartbeat_at: "2026-12-06T12:00:00Z", lease_expires_at: "2026-12-06T12:30:00Z"}
      assert Lease.status(record(), at(@ttl - 1)) == :live
      assert Lease.status(record(), at(@ttl)) == :expired
      refute Lease.expired?(record(), at(@ttl - 1))
      assert Lease.expired?(record(), at(@ttl + 60))
    end

    test "renewal is due once half the TTL is left, and a renewed lease is live again" do
      refute Lease.renew_due?(record(), at(div(@ttl, 2) - 1))
      assert Lease.renew_due?(record(), at(div(@ttl, 2)))

      renewed = Map.merge(record(), Lease.grant(at(div(@ttl, 2))))
      assert Lease.status(renewed, at(@ttl + 1)) == :live
      refute Lease.renew_due?(renewed, at(@ttl - 1))
    end

    test "a pre-lease record never expires and is due for its first heartbeat; a released one is neither" do
      legacy = record(%{heartbeat_at: nil, lease_expires_at: nil})
      assert Lease.status(legacy, at(10 * @ttl)) == :none
      refute Lease.expired?(legacy, at(10 * @ttl))
      assert Lease.renew_due?(legacy, @t0)

      released = record(%{state: "released", reason: "release"})
      refute Lease.expired?(released, at(10 * @ttl))
      refute Lease.renew_due?(released, at(10 * @ttl))
    end

    test "lease fields round-trip through the record bytes and stay optional" do
      leased = record()
      assert {:ok, ^leased} = leased |> Record.encode() |> Record.decode()

      legacy = record(%{heartbeat_at: nil, lease_expires_at: nil})
      refute Record.encode(legacy) =~ "lease_expires_at"
      assert {:ok, ^legacy} = legacy |> Record.encode() |> Record.decode()
      assert Record.new(Map.from_struct(%{leased | lease_expires_at: "soon"})) == {:error, {:invalid, :lease_expires_at}}
    end
  end

  describe "heartbeat of a running ticket" do
    defp heartbeat_opts(registered, read, now) do
      parent = self()

      [
        now: now,
        lease_registered_fun: fn _ -> {:ok, registered} end,
        ownership_read_fun: fn repo, ticket, _ -> send(parent, {:read, repo, ticket}) && read end,
        ownership_heartbeat_fun: fn _repo, _ticket, observed, opts ->
          send(parent, {:heartbeat, observed.oid})
          {:won, Map.merge(observed.record, Lease.grant(opts[:now]))}
        end,
        lease_register_fun: fn _issue, record -> send(parent, {:registered, record}) end
      ]
    end

    @issue %{identifier: "12", labels: []}

    test "renews when due and re-registers the extended claim at the same epoch" do
      mine = record()
      opts = heartbeat_opts(mine, {:ok, %{oid: "c1", record: mine}}, at(div(@ttl, 2) + 5))

      assert {:renewed, renewed} = LeaseGate.heartbeat(@issue, opts)
      assert renewed.epoch == mine.epoch
      assert renewed.lease_expires_at == "2026-12-06T12:45:05Z"
      assert_received {:heartbeat, "c1"}
      assert_received {:registered, ^renewed}
    end

    test "makes no read before renewal is due" do
      opts = heartbeat_opts(record(), {:ok, %{oid: "c1", record: record()}}, at(60))
      assert LeaseGate.heartbeat(@issue, opts) == {:skipped, :not_due}
      refute_received {:read, _, _}
    end

    test "does not renew a ref that moved to another epoch" do
      moved = record(%{epoch: 4, previous_epoch: 3, reason: "reclaim", gateway_id: String.duplicate("b", 26)})
      parent = self()
      opts = heartbeat_opts(record(), {:ok, %{oid: "c2", record: moved}}, at(@ttl + 1)) ++ [lease_fence_fun: &send(parent, {:fence, &1})]
      assert LeaseGate.heartbeat(@issue, opts) == {:skipped, :moved}
      refute_received {:heartbeat, _}
      assert_received {:fence, "12"}
    end

    test "a lost or unreadable write is skipped without re-registering" do
      lost = Keyword.put(heartbeat_opts(record(), {:ok, %{oid: "c1", record: record()}}, at(@ttl)), :ownership_heartbeat_fun, fn _, _, _, _ -> {:lost, record()} end)
      assert {:skipped, {:lost, _}} = LeaseGate.heartbeat(@issue, lost)

      unreadable = heartbeat_opts(record(), {:unknown, :rate_limited}, at(@ttl))
      assert LeaseGate.heartbeat(@issue, unreadable) == {:skipped, {:unreadable, :rate_limited}}
      refute_received {:registered, _}
    end
  end

  describe "expiring" do
    test "the owner stops two minutes before expiry, before anyone may reclaim" do
      refute Lease.expiring?(record(), at(@ttl - 121))
      assert Lease.expiring?(record(), at(@ttl - 120))
      assert Lease.expiring?(record(), at(@ttl + 1))
      refute Lease.expired?(record(), at(@ttl - 120))
    end

    test "a pre-lease or released record never expires" do
      refute Lease.expiring?(record(%{heartbeat_at: nil, lease_expires_at: nil}), at(10 * @ttl))
      refute Lease.expiring?(record(%{state: "released"}), at(10 * @ttl))
    end
  end

  describe "poll_reconcile after a reclaim" do
    defp poll(labels, registered) do
      parent = self()

      Aiur.Ownership.poll_reconcile(%{@issue | labels: labels},
        ownership_enabled: true,
        ownership_self: @pc,
        lease_registered_fun: fn _ -> registered end,
        ownership_unlabel_fun: &send(parent, {:unlabel, &1, &2}),
        ownership_label_fun: &send(parent, {:label, &1.identifier, &2}),
        ownership_alert_fun: &send(parent, {:alert, &1.identifier, &2})
      )
    end

    test "a previous owner's leftover gateway label is removed, not held as ambiguous" do
      poll(["gateway:pc", "gateway:nook"], {:ok, record(%{reason: "reclaim"})})
      assert_received {:unlabel, "12", "gateway:nook"}
      refute_received {:label, _, _}
      refute_received {:alert, _, _}

      poll(["gateway:nook"], {:ok, record(%{reason: "reclaim"})})
      assert_received {:unlabel, "12", "gateway:nook"}
      assert_received {:label, "12", "pc"}
    end

    test "the same labels on a ticket we did not reclaim still alert" do
      poll(["gateway:pc", "gateway:nook"], {:ok, record()})
      assert_received {:alert, "12", :label_disagrees}
      refute_received {:unlabel, _, _}

      poll(["gateway:pc", "gateway:nook"], :error)
      assert_received {:alert, "12", :label_disagrees}
    end
  end
end
