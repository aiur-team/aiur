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

  test "waits for startup grace and alerts once per prefix as the affected tickets change" do
    now = ~U[2026-12-01 12:00:00Z]
    first = orphan_ticket("842", "pc:todo", now)
    second = orphan_ticket("843", "pc:rework", now)
    other = orphan_ticket("844", "nuc:todo", now)
    before_init = System.monotonic_time(:millisecond)
    state = orphan_monitor(false, [first, second, other])
    after_init = System.monotonic_time(:millisecond)
    assert state.orphan_alert_after_ms in (before_init + 120_000)..(after_init + 120_000)

    state = Monitor.scan(state, now, state.orphan_alert_after_ms - 1)
    refute_received {:alert, _, _}
    refute_received {:event, _, _}

    state = Monitor.scan(state, now, state.orphan_alert_after_ms)
    pc_topic = "system.ticket_ledger.orphaned_prefix.cGM"
    assert_received {:alert, ^pc_topic, [durable: true, needs_attention: true, message: "2 open tickets use the pc: prefix with no known owner.", reason: _]}
    nuc_topic = "system.ticket_ledger.orphaned_prefix.bnVj"
    assert_received {:alert, ^nuc_topic, [durable: true, needs_attention: true, message: "1 open ticket uses the nuc: prefix with no known owner.", reason: _]}
    refute_received {:alert, _, _}
    refute_received {:event, _, _}

    state = Monitor.scan(%{state | snapshot: fn -> snapshot(false, [second]) end}, now, state.orphan_alert_after_ms)
    nuc_resolution = nuc_topic <> ".resolved"
    assert_received {:alert, ^nuc_resolution, opts}
    refute opts[:needs_attention]
    refute_received {:alert, _, _}

    _state = Monitor.scan(%{state | snapshot: fn -> snapshot(false, []) end}, now, state.orphan_alert_after_ms)
    pc_resolution = pc_topic <> ".resolved"
    assert_received {:alert, ^pc_resolution, _}
  end

  test "registered, configured and live heartbeat prefixes suppress orphan attentions" do
    now = ~U[2026-12-01 12:00:00Z]
    old = DateTime.add(now, -86_400_001, :millisecond)

    tickets = [
      orphan_ticket("842", "agent:rework", old),
      orphan_ticket("843", "nuc:todo", old),
      orphan_ticket("844", "remote:todo", old),
      orphan_ticket("845", "retired:todo", now),
      %{orphan_ticket("846", "pc:todo", old) | labels: ["agent:rework", "pc:todo"]},
      %{orphan_ticket("847", "pc:todo", old) | labels: ["pc:todo", "agent:rework"]}
    ]

    state = orphan_monitor(false, tickets)

    ledger_opts = [
      own_prefix: "PC",
      peer_prefixes: ["Nuc"],
      registry_fun: fn -> Aiur.Gateway.Registry.validate(%{"instances" => %{"other-host" => %{"label_prefix" => "Agent"}}}) end,
      roster_fun: fn ->
        {:ok, %{instances: [%{state: :live, tracker_label_prefix: "Remote"}, %{state: :stale, tracker_label_prefix: "retired"}]}}
      end
    ]

    state = %{state | stalled_fun: fn snapshot, opts -> Aiur.TicketLedger.monitor_rows(snapshot, opts ++ ledger_opts) end}

    _state = Monitor.scan(state, now, state.orphan_alert_after_ms)
    assert_received {:alert, _, [durable: true, needs_attention: true, message: "1 open ticket uses the retired: prefix with no known owner.", reason: _]}
    assert_received {:event, "ticket.846.stalled", %{reason: "todo_idle"}}
    assert_received {:event, "ticket.847.stalled", %{reason: "todo_idle"}}
    refute_received {:alert, _, _}
    refute_received {:event, _, _}
  end

  test "a restart keeps an existing summary open through an ownership outage and clears it on recovery" do
    now = ~U[2026-12-01 12:00:00Z]
    ticket = orphan_ticket("842", "pc:todo", now)
    topic = "system.ticket_ledger.orphaned_prefix.cGM"
    state = orphan_monitor(false, [ticket])
    state = %{state | alert_feed: fn _opts -> [%{"topic" => topic}] end}

    state = Monitor.scan(state, now, state.orphan_alert_after_ms)
    refute_received {:alert, _, _}

    unavailable = fn snapshot, opts -> Aiur.TicketLedger.monitor_rows(snapshot, Keyword.put(opts, :owned_prefixes, ["agent", "*"])) end
    next = Monitor.scan(%{state | stalled_fun: unavailable}, now, state.orphan_alert_after_ms)
    refute_received {:alert, _, _}

    recovered = fn snapshot, opts -> Aiur.TicketLedger.monitor_rows(snapshot, Keyword.put(opts, :owned_prefixes, ["agent", "pc"])) end
    _state = Monitor.scan(%{next | stalled_fun: recovered}, now, state.orphan_alert_after_ms)
    resolution = topic <> ".resolved"
    assert_received {:alert, ^resolution, _}
    refute_received {:alert, _, _}
  end

  test "a failed orphan alert is retried and a truncated scan does not resolve missing prefixes" do
    now = ~U[2026-12-01 12:00:00Z]
    count = :counters.new(1, [])
    messages = self()
    state = orphan_monitor(true, [orphan_ticket("842", "pc:todo", now)])

    state = %{
      state
      | alert_fun: fn topic, opts ->
          :counters.add(count, 1, 1)
          send(messages, {:alert, topic, opts})
          if :counters.get(count, 1) == 1, do: {:error, :unavailable}, else: :ok
        end
    }

    state = Monitor.scan(state, now, state.orphan_alert_after_ms)
    assert_received {:alert, topic, opts}
    assert opts[:message] =~ "At least 1 open ticket"
    state = Monitor.scan(state, now, state.orphan_alert_after_ms)
    assert_received {:alert, ^topic, _}
    state = Monitor.scan(%{state | snapshot: fn -> snapshot(true, []) end}, now, state.orphan_alert_after_ms)
    refute_received {:alert, _, _}

    _state = Monitor.scan(%{state | snapshot: fn -> snapshot(false, []) end}, now, state.orphan_alert_after_ms)
    resolution = topic <> ".resolved"
    assert_received {:alert, ^resolution, _}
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

  defp orphan_ticket(id, label, now) do
    %{identifier: id, labels: [label], updated_at: now, created_at: now, url: "https://example/#{id}"}
  end

  defp snapshot(truncated?, tickets), do: %Snapshot{status: :available, truncated?: truncated?, tickets: tickets}

  defp orphan_monitor(truncated?, tickets) do
    messages = self()

    {:ok, state} =
      Monitor.init(
        snapshot: fn -> snapshot(truncated?, tickets) end,
        alert_feed: fn _opts -> [] end,
        event_fun: fn topic, payload, _opts ->
          send(messages, {:event, topic, payload})
          :ok
        end,
        alert_fun: fn topic, opts ->
          send(messages, {:alert, topic, opts})
          :ok
        end
      )

    Map.put(state, :stalled_fun, fn snapshot, opts -> Aiur.TicketLedger.monitor_rows(snapshot, Keyword.put(opts, :owned_prefixes, ["agent"])) end)
  end

  defp monitor_rows(snapshot, opts) do
    now = Keyword.fetch!(opts, :now)

    rows =
      Enum.map(snapshot.tickets, fn ticket ->
        %{
          ticket: ticket,
          reason: :error,
          age_ms: DateTime.diff(now, ticket.updated_at, :millisecond),
          limit_ms: 3_600_000,
          state_label: List.first(ticket.labels)
        }
      end)

    {:ok, rows, true}
  end
end
