defmodule Aiur.TicketLedger.Monitor do
  @moduledoc "Monitors the open-ticket snapshot and emits one wake per stalled period."
  use GenServer

  alias Aiur.AlertFeed
  alias Aiur.Alerts
  alias Aiur.Events
  alias Aiur.OpenTicketSource
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger

  @interval_ms 60_000
  @orphan_alert_grace_ms 120_000
  @orphan_topic "system.ticket_ledger.orphaned_prefix."

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts)

  @impl true
  def init(opts) do
    Process.send_after(self(), :scan, 0)

    {:ok,
     %{
       snapshot: Keyword.get(opts, :snapshot, &OpenTicketSource.snapshot/0),
       stalled_fun: Keyword.get(opts, :stalled_fun, &TicketLedger.monitor_rows/2),
       event_fun: Keyword.get(opts, :event_fun, &Events.publish/3),
       alert_fun: Keyword.get(opts, :alert_fun, &Alerts.emit_system/2),
       alert_feed: Keyword.get(opts, :alert_feed, &AlertFeed.list/1),
       active: %{},
       orphan_alerts: nil,
       orphan_alert_after_ms: System.monotonic_time(:millisecond) + @orphan_alert_grace_ms
     }}
  end

  @impl true
  def handle_info(:scan, state) do
    next = scan(state, DateTime.utc_now())
    Process.send_after(self(), :scan, @interval_ms)
    {:noreply, next}
  end

  @doc false
  @spec scan(map(), DateTime.t(), integer()) :: map()
  def scan(state, now, monotonic_ms \\ System.monotonic_time(:millisecond)) do
    case state.snapshot.() do
      %Snapshot{status: :available} = snapshot ->
        scan_available(state, snapshot, now, monotonic_ms)

      _unavailable ->
        state
    end
  end

  defp scan_available(state, snapshot, now, monotonic_ms) do
    case state.stalled_fun.(snapshot, now: now) do
      {:ok, rows, ownership_known?} ->
        {orphaned, stalled} = Enum.split_with(rows, &(&1.reason == :orphaned_prefix))
        current = Map.new(stalled, &{&1.ticket.identifier, &1})
        current = if snapshot.truncated?, do: Map.merge(state.active, current), else: current
        active = publish_changes(state.active, current, state.event_fun)
        state = %{state | active: active}
        if ownership_known?, do: update_orphan_alerts(state, orphaned, snapshot.truncated?, monotonic_ms), else: state

      {:error, _reason} ->
        state
    end
  end

  defp publish_changes(previous, current, event_fun) do
    active = Enum.reduce(current, %{}, &retain_published_current(&1, &2, previous, event_fun))
    Enum.reduce(previous, active, &retain_unresolved_previous(&1, &2, current, event_fun))
  end

  defp retain_published_current({id, row}, active, previous, event_fun) do
    if Map.has_key?(previous, id) or publish_succeeded?(publish(event_fun, id, "stalled", row)) do
      Map.put(active, id, row)
    else
      active
    end
  end

  defp retain_unresolved_previous({id, row}, active, current, event_fun) do
    if Map.has_key?(current, id) or not publish_succeeded?(publish(event_fun, id, "stalled.resolved", row)) do
      Map.put(active, id, row)
    else
      active
    end
  end

  defp publish_succeeded?({:error, _reason}), do: false
  defp publish_succeeded?(_result), do: true

  defp update_orphan_alerts(%{orphan_alert_after_ms: deadline} = state, rows, truncated?, monotonic_ms) when monotonic_ms >= deadline do
    counts = Enum.frequencies_by(rows, fn row -> row.orphaned_label |> String.split(":", parts: 2) |> hd() end)
    prefix_set = counts |> Map.keys() |> MapSet.new()
    prior = state.orphan_alerts || seed_orphan_alerts(state.alert_feed)

    pending =
      if truncated? do
        prior
      else
        prior
        |> MapSet.difference(prefix_set)
        |> Enum.reduce(prior, &resolve_orphan_alert(&1, &2, state.alert_fun))
      end

    alerts = Enum.reduce(counts, pending, &remember_orphan_alert(&1, &2, state.alert_fun, truncated?))
    %{state | orphan_alerts: alerts}
  end

  defp update_orphan_alerts(state, _rows, _truncated?, _monotonic_ms), do: state

  defp seed_orphan_alerts(alert_feed) do
    for %{"topic" => @orphan_topic <> encoded} <- alert_feed.(needs_attention: true, agents: ["system"]),
        {:ok, prefix} <- [Base.url_decode64(encoded, padding: false)],
        into: MapSet.new(),
        do: prefix
  end

  defp remember_orphan_alert({prefix, count}, alerted, alert_fun, truncated?) do
    if MapSet.member?(alerted, prefix) do
      alerted
    else
      qualifier = if truncated?, do: "At least ", else: ""
      tickets = if count == 1, do: "open ticket uses", else: "open tickets use"
      message = "#{qualifier}#{count} #{tickets} the #{prefix}: prefix with no known owner."

      case emit_orphan_alert(alert_fun, orphan_topic(prefix), message, true) do
        :ok -> MapSet.put(alerted, prefix)
        _ -> alerted
      end
    end
  end

  defp resolve_orphan_alert(prefix, alerted, alert_fun) do
    case emit_orphan_alert(alert_fun, orphan_topic(prefix) <> ".resolved", "The #{prefix}: prefix is no longer flagged as orphaned.", false) do
      :ok -> MapSet.delete(alerted, prefix)
      _ -> alerted
    end
  end

  defp orphan_topic(prefix), do: @orphan_topic <> Base.url_encode64(prefix, padding: false)

  defp emit_orphan_alert(alert_fun, topic, message, needs_attention) do
    alert_fun.(topic, durable: true, needs_attention: needs_attention, message: message, reason: message)
  end

  defp publish(event_fun, id, suffix, row) do
    payload = %{
      reason: Atom.to_string(row.reason),
      age_ms: row.age_ms,
      limit_ms: row.limit_ms,
      state: Map.get(row, :state_label),
      url: row.ticket.url,
      blockers: Map.get(row.ticket, :blocked_by, []),
      blockers_known: Map.get(row.ticket, :blockers_known?, false),
      orphaned_label: Map.get(row, :orphaned_label),
      suggested_label: Map.get(row, :suggested_label)
    }

    event_fun.("ticket.#{id}.#{suffix}", payload, issue_number: id)
  end
end
