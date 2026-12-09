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

    assert {:ok,
            [
              %{
                ticket: %{identifier: "41"},
                reason: :error,
                age_ms: 3_600_001,
                limit_ms: 3_600_000
              }
            ]} =
             TicketLedger.stalled(snapshot, now: now)
  end

  test "does not present an unavailable snapshot as an empty healthy ledger" do
    assert {:error, {:snapshot_not_available, :stale}} =
             TicketLedger.stalled(%Snapshot{status: :stale, tickets: []})
  end

  test "names a stale todo ticket's blocker as the cause" do
    now = ~U[2026-12-01 12:00:00Z]
    old = DateTime.add(now, -86_400_001, :millisecond)

    blocked =
      ticket("43", "agent:todo", old)
      |> Map.put(:blocked_by, ["42"])
      |> Map.put(:blockers_known?, true)

    assert {:ok, [%{reason: :blocker, ticket: %{blocked_by: ["42"]}}]} =
             TicketLedger.stalled(%Snapshot{status: :available, tickets: [blocked]}, now: now)
  end

  test "reports a state label immediately when no live instance owns its prefix" do
    now = ~U[2026-12-01 12:00:00Z]
    snapshot = %Snapshot{status: :available, tickets: [ticket("44", "pc:todo", now)]}

    assert {:ok, [%{reason: :orphaned_prefix, limit_ms: 0, ticket: %{identifier: "44"}}]} =
             TicketLedger.stalled(snapshot, now: now, owned_prefixes: ["agent"])
  end

  test "ignores unlabeled tickets and applies the state age limit to owned custom prefixes" do
    now = ~U[2026-12-01 12:00:00Z]
    old = DateTime.add(now, -86_400_001, :millisecond)

    snapshot = %Snapshot{
      status: :available,
      tickets: [
        ticket("45", "agent:error", old) |> Map.put(:labels, []),
        ticket("46", "pc:todo", old)
      ]
    }

    assert {:ok, [%{ticket: %{identifier: "46"}, reason: :todo_idle, state_label: "pc:todo"}]} =
             TicketLedger.stalled(snapshot, now: now, owned_prefixes: ["pc"])
  end

  test "does not call a prefix orphaned when the live-instance roster is unavailable" do
    now = ~U[2026-12-01 12:00:00Z]
    old = DateTime.add(now, -86_400_001, :millisecond)
    snapshot = %Snapshot{status: :available, tickets: [ticket("47", "pc:todo", old)]}

    assert {:ok, [%{reason: :todo_idle, state_label: "pc:todo"}]} =
             TicketLedger.stalled(snapshot,
               now: now,
               own_prefix: "agent",
               roster_fun: fn -> {:error, :roster_unavailable} end
             )
  end

  test "GitHub config parses peer prefixes and rejects wildcard or state labels" do
    alias Aiur.Config.Schema.Github

    changeset = Github.changeset(%Github{}, %{"peer_prefixes" => ["agent", "dev.nuc"]})
    assert {:ok, %{peer_prefixes: ["agent", "dev.nuc"]}} = Ecto.Changeset.apply_action(changeset, :validate)

    for invalid <- ["*", "agent:todo", nil] do
      changeset = Github.changeset(%Github{}, %{"peer_prefixes" => [invalid]})
      assert {:error, %{errors: [peer_prefixes: {_, _}]}} = Ecto.Changeset.apply_action(changeset, :validate)
    end
  end

  defp ticket(identifier, label, updated_at) do
    %{identifier: identifier, labels: [label], updated_at: updated_at, created_at: updated_at}
  end
end
