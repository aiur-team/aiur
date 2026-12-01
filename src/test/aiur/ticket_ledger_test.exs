defmodule Aiur.TicketLedgerTest do
  use ExUnit.Case, async: true

  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger

  test "reports only tickets beyond the limit for their active state" do
    now = ~U[2026-12-01 12:00:00Z]
    old = DateTime.add(now, -3_600_001, :millisecond)
    recent = DateTime.add(now, -3_599_999, :millisecond)

    snapshot = %Snapshot{
      status: :available,
      tickets: [ticket("41", "agent:error", old), ticket("42", "agent:rework", recent)]
    }

    assert {:ok, [%{ticket: %{identifier: "41"}, reason: :error, age_ms: 3_600_001, limit_ms: 3_600_000}]} =
             TicketLedger.stalled(snapshot, now: now)
  end

  test "does not present an unavailable snapshot as an empty healthy ledger" do
    assert {:error, {:snapshot_not_available, :stale}} =
             TicketLedger.stalled(%Snapshot{status: :stale, tickets: []})
  end

  test "names a stale todo ticket's blocker as the cause" do
    now = ~U[2026-12-01 12:00:00Z]
    old = DateTime.add(now, -86_400_001, :millisecond)
    blocked = Map.put(ticket("43", "agent:todo", old), :blocked_by, ["42"])

    assert {:ok, [%{reason: :blocker, ticket: %{blocked_by: ["42"]}}]} =
             TicketLedger.stalled(%Snapshot{status: :available, tickets: [blocked]}, now: now)
  end

  test "reports a state label immediately when no live instance owns its prefix" do
    now = ~U[2026-12-01 12:00:00Z]
    snapshot = %Snapshot{status: :available, tickets: [ticket("44", "pc:todo", now)]}

    assert {:ok, [%{reason: :orphaned_prefix, limit_ms: 0, ticket: %{identifier: "44"}}]} =
             TicketLedger.stalled(snapshot, now: now, owned_prefixes: ["agent"])
  end

  defp ticket(identifier, label, updated_at) do
    %{identifier: identifier, labels: [label], updated_at: updated_at, created_at: updated_at}
  end
end
