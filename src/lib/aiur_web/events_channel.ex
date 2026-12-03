defmodule AiurWeb.EventsChannel do
  @moduledoc false
  use Phoenix.Channel
  alias Aiur.Events.Export
  alias AiurWeb.{EventsQuery, FinancialDataAccess}

  # A join or slow client further behind than this resets to the head instead
  # of decoding the backlog; a stale cursor once replayed a whole journal (#8267).
  @max_backlog 2_000

  @impl true
  def join("events:feed", payload, %{assigns: %{events_authenticated: true}} = socket) do
    with true <- Export.enabled?(),
         {:ok, query} <- EventsQuery.join(payload),
         :ok <- subscribe(),
         :ok <- authorize(socket) do
      schedule_auth(socket.assigns.events_expires_at_ms)
      send(self(), :backlog)
      {:ok, assign(socket, replaying: false, waiting: false, read: nil, pending: [], query: query, last_pushed_seq: query.after, epoch: Keyword.get(query.opts, :epoch))}
    else
      false -> {:error, %{reason: "feature_disabled"}}
      {:error, reason} -> {:error, %{reason: Atom.to_string(reason)}}
    end
  end

  def join("events:feed", _payload, _socket), do: {:error, %{reason: "unauthorized"}}

  @impl true
  def handle_in(_event, _payload, socket), do: {:reply, {:error, %{reason: "read_only"}}, socket}

  @impl true
  def handle_info(:backlog, socket) do
    Process.send_after(self(), :heartbeat, 25_000)
    if starting?(Export.status()), do: {:noreply, assign(socket, waiting: true)}, else: live(socket)
  end

  def handle_info(:replay, socket), do: drain(socket)

  def handle_info({ref, result}, %{assigns: %{read: %Task{ref: ref}}} = socket) do
    Process.demonitor(ref, [:flush])
    socket = assign(socket, read: nil)

    case result do
      {:ok, page} -> push_page(socket, page)
      {:reset, meta} -> reset(socket, meta)
      {:error, :events_unavailable} -> stop_error(socket, "events_unavailable")
    end
  end

  # A caught-up channel pushes the appended record straight from the broadcast;
  # a journal read decodes whole segments, once per append before #8267.
  def handle_info({:export_appended, _head, _epoch, record}, %{assigns: %{read: %Task{}}} = socket), do: {:noreply, buffer(socket, record)}

  def handle_info({:export_appended, head, epoch, record}, %{assigns: %{epoch: epoch, last_pushed_seq: last, waiting: false, replaying: false}} = socket)
      when head == last + 1 do
    status = Export.status()

    # A mailbox this far behind the head is a slow client; reset as a read would.
    if status.head_seq - last > @max_backlog do
      reset(socket, status)
    else
      if Export.matches?(record, socket.assigns.query.patterns), do: push(socket, "record", record)
      {:noreply, assign(socket, last_pushed_seq: head)}
    end
  end

  def handle_info({:export_appended, _head, _epoch, _record}, socket), do: live(socket)

  def handle_info(:heartbeat, socket) do
    case live(socket) do
      {:noreply, %{assigns: %{waiting: true}} = socket} ->
        Process.send_after(self(), :heartbeat, 25_000)
        {:noreply, socket}

      {:noreply, socket} ->
        push(socket, "heartbeat", %{head_seq: Export.status().head_seq, observed_at: DateTime.to_iso8601(DateTime.utc_now())})
        Process.send_after(self(), :heartbeat, 25_000)
        {:noreply, socket}

      stopped ->
        stopped
    end
  end

  def handle_info(:auth_expiring, socket) do
    push(socket, "record", %{type: "auth_expiring", in_ms: max(socket.assigns.events_expires_at_ms - System.system_time(:millisecond), 0)})
    {:noreply, socket}
  end

  def handle_info(:auth_expired, socket), do: {:stop, :normal, socket}
  def handle_info({FinancialDataAccess, :configuration_changed, generation}, %{assigns: %{events_generation: generation}} = socket), do: {:noreply, socket}
  def handle_info({FinancialDataAccess, :configuration_changed, _generation}, socket), do: {:stop, :normal, socket}
  def handle_info(_message, socket), do: {:noreply, socket}

  @impl true
  def terminate(_reason, socket) do
    if socket.assigns[:read], do: Task.shutdown(socket.assigns.read, :brutal_kill)
    :ok
  end

  defp subscribe do
    :ok = Phoenix.PubSub.subscribe(Aiur.PubSub, "events:export")
    FinancialDataAccess.subscribe_to_configuration_changes()
  end

  defp authorize(socket) do
    generation = socket.assigns.events_generation

    with {:ok, ^generation} <- FinancialDataAccess.current_configuration_generation(),
         true <- socket.assigns.events_expires_at_ms > System.system_time(:millisecond) do
      :ok
    else
      _ -> {:error, :unauthorized}
    end
  end

  defp schedule_auth(expires_at) do
    remaining = max(expires_at - System.system_time(:millisecond), 0)
    Process.send_after(self(), :auth_expired, remaining)
    Process.send_after(self(), :auth_expiring, max(remaining - 30_000, 0))
  end

  defp live(socket) do
    status = Export.status()

    cond do
      not Export.enabled?() -> stop_error(socket, "feature_disabled")
      starting?(status) -> {:noreply, socket}
      status.state != :available -> stop_error(socket, "events_unavailable")
      socket.assigns[:waiting] -> resume(socket, status)
      socket.assigns.replaying -> {:noreply, socket}
      status.head_seq - socket.assigns.last_pushed_seq > @max_backlog -> reset(socket, status)
      true -> drain(socket)
    end
  end

  # After a restart the exporter recovers its journal before it serves reads,
  # which took over two minutes on a 19 MB journal. Erroring then made clients
  # rejoin every second for the whole recovery; a joined client now waits and
  # replays from its cursor once the exporter's first append lands.
  defp starting?(%{state: :unavailable, reason: nil}), do: true
  defp starting?(_status), do: false

  defp resume(socket, status) do
    socket |> assign(waiting: false, last_pushed_seq: socket.assigns.last_pushed_seq || status.head_seq) |> live()
  end

  # The journal read decodes whole segments, so it runs in a task linked to the
  # channel: heartbeats and auth timers keep running, and the read dies with it.
  defp drain(%{assigns: %{read: %Task{}}} = socket), do: {:noreply, socket}

  defp drain(socket) do
    status = Export.status()
    if status.head_seq == socket.assigns.last_pushed_seq and status.epoch == socket.assigns.epoch, do: {:noreply, assign(socket, replaying: false)}, else: start_read(socket)
  end

  defp start_read(socket) do
    opts = if socket.assigns.epoch, do: [epoch: socket.assigns.epoch], else: []
    read = Application.get_env(:aiur, :events_channel_read_fun, &Export.read/4)
    args = [socket.assigns.last_pushed_seq, 500, socket.assigns.query.patterns, opts]
    task = Task.Supervisor.async(Aiur.TaskSupervisor, fn -> apply(read, args) end)
    {:noreply, assign(socket, read: task, replaying: true)}
  end

  defp push_page(socket, page) do
    Enum.each(page.records, &push(socket, "record", &1))
    more? = length(page.records) == 500
    cursor = if more?, do: List.last(page.records)["seq"], else: page.head_seq
    socket = assign(socket, last_pushed_seq: cursor, epoch: page.epoch, replaying: more?)
    socket = if more?, do: assign(socket, pending: []), else: flush(socket)
    # Only a gap the buffered appends cannot fill costs another journal read.
    if more? or Export.status().head_seq > socket.assigns.last_pushed_seq, do: send(self(), :replay)
    {:noreply, socket}
  end

  # Appends that land during a read are held (up to the reset bound) and pushed
  # after it, so a busy feed does not turn into back-to-back segment decodes.
  defp buffer(%{assigns: %{pending: pending}} = socket, record) when length(pending) < @max_backlog, do: assign(socket, pending: [record | pending])
  defp buffer(socket, _record), do: socket

  defp flush(socket) do
    cursor = socket.assigns.last_pushed_seq
    records = socket.assigns.pending |> Enum.reverse() |> Enum.drop_while(&(&1["seq"] <= cursor))
    socket = assign(socket, pending: [])

    # The single exporter broadcasts in seq order, so the last seq proves no gap.
    if records != [] and List.last(records)["seq"] == cursor + length(records) do
      Enum.each(records, &if(Export.matches?(&1, socket.assigns.query.patterns), do: push(socket, "record", &1)))
      assign(socket, last_pushed_seq: List.last(records)["seq"])
    else
      socket
    end
  end

  defp reset(socket, meta) do
    push(socket, "record", Map.take(meta, [:oldest_seq, :head_seq, :epoch]) |> Map.put(:type, "reset"))
    {:noreply, assign(socket, last_pushed_seq: meta.head_seq, epoch: meta.epoch, replaying: false)}
  end

  defp stop_error(socket, code) do
    push(socket, "record", %{type: "error", code: code})
    {:stop, :normal, socket}
  end
end
