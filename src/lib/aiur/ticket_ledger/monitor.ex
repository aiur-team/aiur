defmodule Aiur.TicketLedger.Monitor do
  @moduledoc "Monitors the open-ticket snapshot and emits one wake per stalled period."
  use GenServer

  alias Aiur.Alerts
  alias Aiur.Events
  alias Aiur.OpenTicketSource
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.TicketLedger

  @interval_ms 60_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts)

  @impl true
  def init(opts) do
    Process.send_after(self(), :scan, 0)

    {:ok,
     %{
       snapshot: Keyword.get(opts, :snapshot, &OpenTicketSource.snapshot/0),
       stalled_fun: Keyword.get(opts, :stalled_fun, &TicketLedger.stalled/2),
       event_fun: Keyword.get(opts, :event_fun, &Events.publish/3),
       alert_fun: Keyword.get(opts, :alert_fun, &Alerts.emit_system/2),
       active: %{},
       orphan_alerts: %{}
     }}
  end

  @impl true
  def handle_info(:scan, state) do
    next = scan(state, DateTime.utc_now())
    Process.send_after(self(), :scan, @interval_ms)
    {:noreply, next}
  end

  @doc false
  @spec scan(map(), DateTime.t()) :: map()
  def scan(state, now) do
    case state.snapshot.() do
      %Snapshot{status: :available} = snapshot ->
        scan_available(state, snapshot, now)

      _unavailable ->
        state
    end
  end

  defp scan_available(state, snapshot, now) do
    stalled_fun = Map.get(state, :stalled_fun, &TicketLedger.stalled/2)

    case stalled_fun.(snapshot, now: now) do
      {:ok, rows} ->
        current = Map.new(rows, &{&1.ticket.identifier, &1})
        current = if snapshot.truncated?, do: Map.merge(state.active, current), else: current
        active = publish_changes(state.active, current, state.event_fun)
        orphan_alerts = update_orphan_alerts(state, current)
        Map.merge(state, %{active: active, orphan_alerts: orphan_alerts})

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
    if Map.has_key?(current, id) or
         not publish_succeeded?(publish(event_fun, id, "stalled.resolved", row)) do
      Map.put(active, id, row)
    else
      active
    end
  end

  defp publish_succeeded?({:error, _reason}), do: false
  defp publish_succeeded?(_result), do: true

  defp update_orphan_alerts(state, current) do
    orphan_rows =
      Enum.filter(current, fn {_id, row} -> row.reason == :orphaned_prefix end) |> Map.new()

    prior = Map.get(state, :orphan_alerts, %{})

    delivered = Enum.reduce(orphan_rows, prior, &remember_orphan_alert(&1, &2, state))

    unresolved =
      Enum.reduce(prior, %{}, &retain_unresolved_alert(&1, &2, orphan_rows, state))

    Map.merge(Map.take(delivered, Map.keys(orphan_rows)), unresolved)
  end

  defp remember_orphan_alert({id, row}, delivered, state) do
    if Map.has_key?(delivered, id),
      do: delivered,
      else: store_orphan_alert(id, row, delivered, state)
  end

  defp store_orphan_alert(id, row, delivered, state) do
    case orphan_alert(alert_fun(state), id, row, false) do
      :ok -> Map.put(delivered, id, row)
      _ -> delivered
    end
  end

  defp retain_unresolved_alert({id, row}, pending, orphan_rows, state) do
    if Map.has_key?(orphan_rows, id),
      do: pending,
      else: deliver_resolution(id, row, pending, state)
  end

  defp deliver_resolution(id, row, pending, state) do
    case orphan_alert(alert_fun(state), id, row, true) do
      :ok -> pending
      _ -> Map.put(pending, id, row)
    end
  end

  defp alert_fun(state), do: Map.get(state, :alert_fun, &Alerts.emit_system/2)

  defp orphan_alert(alert_fun, id, row, resolved?) do
    suffix = if resolved?, do: ".resolved", else: ""
    topic = "ticket.#{id}.agent.attention.orphaned_prefix#{suffix}"
    action = if resolved?, do: "was cleared", else: "has no live owner"

    message =
      "Ticket ##{id} uses #{row.orphaned_label}, which #{action}; relabel it as #{row.suggested_label} or start an instance using that prefix."

    alert_fun.(topic,
      durable: true,
      needs_attention: not resolved?,
      message: message,
      reason: message
    )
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
