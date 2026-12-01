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
       event_fun: Keyword.get(opts, :event_fun, &Events.publish/3),
       active: %{}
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
        {:ok, rows} = TicketLedger.stalled(snapshot, now: now)
        current = Map.new(rows, &{&1.ticket.identifier, &1})
        publish_changes(state.active, current, state.event_fun)
        %{state | active: current}

      _unavailable ->
        state
    end
  end

  defp publish_changes(previous, current, event_fun) do
    Enum.each(current, &publish_current(previous, &1, event_fun))
    Enum.each(previous, &publish_removed(current, &1, event_fun))
  end

  defp publish_current(previous, {id, row}, event_fun) do
    if Map.has_key?(previous, id) do
      :ok
    else
      publish(event_fun, id, "stalled", row)
      if row.reason == :orphaned_prefix, do: orphan_alert(id, row, false)
    end
  end

  defp publish_removed(current, {id, row}, event_fun) do
    if Map.has_key?(current, id) do
      :ok
    else
      publish(event_fun, id, "stalled.resolved", row)
      if row.reason == :orphaned_prefix, do: orphan_alert(id, row, true)
    end
  end

  defp orphan_alert(id, row, resolved?) do
    suffix = if resolved?, do: ".resolved", else: ""
    topic = "ticket.#{id}.agent.attention.orphaned_prefix#{suffix}"
    action = if resolved?, do: "was cleared", else: "has no live owner"
    message = "Ticket ##{id} uses #{row.orphaned_label}, which #{action}; relabel it as #{row.suggested_label} or start an instance using that prefix."

    _ = Alerts.emit_system(topic, durable: true, needs_attention: not resolved?, message: message, reason: message)
    :ok
  end

  defp publish(event_fun, id, suffix, row) do
    payload = %{
      reason: Atom.to_string(row.reason),
      age_ms: row.age_ms,
      limit_ms: row.limit_ms,
      state: state_label(row.ticket),
      url: row.ticket.url,
      blockers: Map.get(row.ticket, :blocked_by, []),
      orphaned_label: Map.get(row, :orphaned_label),
      suggested_label: Map.get(row, :suggested_label)
    }

    _ = event_fun.("ticket.#{id}.#{suffix}", payload, issue_number: id)
    :ok
  end

  defp state_label(ticket), do: Enum.find(ticket.labels, &String.starts_with?(&1, "agent:"))
end
