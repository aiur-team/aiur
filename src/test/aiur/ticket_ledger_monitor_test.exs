defmodule Aiur.TicketLedger.MonitorTest do
  use ExUnit.Case, async: true

  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger.Monitor

  test "emits one stalled wake and one resolved wake per stale period" do
    now = ~U[2026-12-01 12:00:00Z]
    old = DateTime.add(now, -3_600_001, :millisecond)
    ticket = %{identifier: "841", labels: ["agent:error"], updated_at: old, url: "https://example/841"}
    messages = self()

    state = %{
      active: %{},
      snapshot: fn -> %Snapshot{status: :available, tickets: [ticket]} end,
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
end
