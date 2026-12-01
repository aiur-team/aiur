defmodule Aiur.TicketLedger.MonitorTest do
  use ExUnit.Case, async: true

  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger.Monitor

  test "emits one stalled wake and one resolved wake per stale period" do
    now = ~U[2026-12-01 12:00:00Z]
    old = DateTime.add(now, -3_600_001, :millisecond)

    ticket = %{
      identifier: "841",
      labels: ["agent:error"],
      updated_at: old,
      url: "https://example/841"
    }

    messages = self()

    state = %{
      active: %{},
      snapshot: fn -> %Snapshot{status: :available, tickets: [ticket]} end,
      stalled_fun: &monitor_rows/2,
      event_fun: fn topic, payload, _opts ->
        send(messages, {:event, topic, payload})
        :ok
      end
    }

    state = Monitor.scan(state, now)
    state = Monitor.scan(state, now)
    assert_receive {:event, "ticket.841.stalled", %{reason: "error", age_ms: 3_600_001}}, 1_000
    refute_receive {:event, _, _}, 0

    state = %{state | snapshot: fn -> %Snapshot{status: :available, tickets: []} end}
    _state = Monitor.scan(state, now)
    assert_receive {:event, "ticket.841.stalled.resolved", %{reason: "error"}}, 1_000
  end

  test "a failed orphan alert is retried and a truncated scan does not resolve missing rows" do
    now = ~U[2026-12-01 12:00:00Z]

    ticket = %{
      identifier: "842",
      labels: ["pc:todo"],
      updated_at: now,
      created_at: now,
      url: "https://example/842"
    }

    messages = self()
    count = :counters.new(1, [])

    state = %{
      active: %{},
      orphan_alerts: %{},
      snapshot: fn -> %Snapshot{status: :available, truncated?: true, tickets: [ticket]} end,
      stalled_fun: &monitor_rows/2,
      event_fun: fn topic, payload, _opts ->
        send(messages, {:event, topic, payload})
        :ok
      end,
      alert_fun: fn _topic, _opts ->
        :counters.add(count, 1, 1)
        attempt = :counters.get(count, 1)
        if attempt == 1, do: {:error, :unavailable}, else: :ok
      end
    }

    state = Monitor.scan(state, now)
    assert state.orphan_alerts == %{}
    state = Monitor.scan(state, now)
    assert Map.has_key?(state.orphan_alerts, "842")

    state = %{
      state
      | snapshot: fn -> %Snapshot{status: :available, truncated?: true, tickets: []} end
    }

    state = Monitor.scan(state, now)
    assert Map.has_key?(state.active, "842")
  end

  test "a failed stall event is retried before the row becomes active" do
    now = ~U[2026-12-01 12:00:00Z]

    ticket = %{
      identifier: "843",
      labels: ["agent:error"],
      updated_at: DateTime.add(now, -3_600_001, :millisecond),
      url: "https://example/843"
    }

    messages = self()
    count = :counters.new(1, [])

    state = %{
      active: %{},
      snapshot: fn -> %Snapshot{status: :available, tickets: [ticket]} end,
      stalled_fun: &monitor_rows/2,
      event_fun: fn topic, payload, _opts ->
        :counters.add(count, 1, 1)

        if :counters.get(count, 1) == 1 do
          {:error, :unavailable}
        else
          send(messages, {:event, topic, payload})
          :ok
        end
      end
    }

    state = Monitor.scan(state, now)
    refute Map.has_key?(state.active, "843")

    state = Monitor.scan(state, now)
    assert Map.has_key?(state.active, "843")
    assert_received {:event, "ticket.843.stalled", %{reason: "error"}}
  end

  test "a missing ticket-ledger runtime keeps the monitor alive for the next scan" do
    snapshot = %Snapshot{status: :available, tickets: []}

    state = %{
      active: %{},
      snapshot: fn -> snapshot end,
      stalled_fun: fn _snapshot, _opts -> {:error, :node_unavailable} end,
      event_fun: fn _, _, _ -> flunk("an unavailable ledger runtime must not publish") end
    }

    assert Monitor.scan(state, DateTime.utc_now()) == state
  end

  defp monitor_rows(snapshot, opts) do
    now = Keyword.fetch!(opts, :now)

    rows =
      Enum.map(snapshot.tickets, fn ticket ->
        orphaned? = Enum.any?(ticket.labels, &String.starts_with?(&1, "pc:"))

        %{
          ticket: ticket,
          reason: if(orphaned?, do: :orphaned_prefix, else: :error),
          age_ms: DateTime.diff(now, ticket.updated_at, :millisecond),
          limit_ms: 3_600_000,
          state_label: List.first(ticket.labels),
          orphaned_label: if(orphaned?, do: "pc:todo"),
          suggested_label: if(orphaned?, do: "agent:todo")
        }
      end)

    {:ok, rows}
  end
end
