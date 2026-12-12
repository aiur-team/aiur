defmodule AiurWeb.BuildLive do
  @moduledoc "Authenticated build home shell with hook-owned content and a bounded initial read."

  use Phoenix.LiveView, layout: {AiurWeb.Layouts, :app}

  require Logger

  alias Aiur.GitHub.Access

  alias AiurWeb.Build.{
    CommandCard,
    Composer,
    Controls,
    Conversation,
    DataSource,
    Freshness,
    OverrideSummary,
    Protocol,
    QueueAdd,
    QueueOrder,
    Read,
    Ticket,
    TicketDoc,
    URLState,
    UsageUpdates,
    WorkflowStages
  }

  alias AiurWeb.BuildOrder.Runtime
  alias AiurWeb.EndpointConfig
  alias AiurWeb.OperatorControlCenter.{AwaitingCommands, DashboardShell, DecisionCommands, NavState, Overview, RouteRegistry}
  alias AiurWeb.Presenter

  @snapshot_timeout_ms 15_000
  @daemon_hint_ms 5_000
  @route RouteRegistry.current_route(:build)

  @impl true
  def mount(params, session, socket) do
    connected = connected?(socket)
    if connected, do: Access.set_dashboard_page(dashboard_page("/", URLState.parse(params)))

    socket =
      socket
      |> assign(:build_fixture_dataset, fixture_dataset(session))
      |> Protocol.init()
      |> Controls.init()
      |> Conversation.init()
      |> TicketDoc.init()
      |> QueueAdd.init()
      |> QueueOrder.init()
      |> Composer.init()
      |> CommandCard.init()
      |> DashboardShell.mount()
      |> UsageUpdates.init(connected)
      |> AwaitingCommands.mount(connected)
      |> OverrideSummary.refresh()
      |> assign(
        open_ticket: nil,
        build_state: :loading,
        build_snapshot: nil,
        daemon_hint: nil,
        dispatch_capacity: nil,
        route: @route,
        tracker_kind: Runtime.tracker_kind(),
        agent_kind: Runtime.agent_kind(),
        analytics: Presenter.analytics_navigation()
      )

    {:ok, if(connected, do: socket |> refresh_dispatch_capacity() |> load_snapshot() |> WorkflowStages.init(), else: socket)}
  end

  @impl true
  def handle_params(params, uri, socket) do
    home = if URLState.legacy?(params), do: Map.merge(URLState.legacy_preset(params), Map.drop(params, ~w(v scope conditions))), else: params
    state = URLState.parse(home)
    previous = socket.assigns[:url_state]
    location = URI.parse(uri)
    if connected?(socket), do: Access.set_dashboard_page(dashboard_page(location.path, state))
    socket = assign(socket, url_path: location.path, url_state: state)
    socket = if previous != nil and previous != state and connected?(socket), do: push_event(socket, "build:url", %{state: state}), else: socket
    query = state |> URLState.to_query() |> keep_project(params["project"])
    {:noreply, socket |> refresh_controls() |> patch_url(location.query || "", query)}
  end

  defp dashboard_page(_path, %{view: "build-order"}), do: :build
  defp dashboard_page(_path, %{view: "list", list: "features"}), do: :features
  defp dashboard_page("/build", _state), do: :build
  defp dashboard_page(_path, _state), do: :units

  # The canonical URL keeps the `AiurWeb.ProjectScope` pick, so a reconnect remounts the same project.
  defp keep_project(query, project) when is_binary(project) and project != "",
    do: [query, URI.encode_query(project: project)] |> Enum.reject(&(&1 == "")) |> Enum.join("&")

  defp keep_project(query, _project), do: query

  defp patch_url(socket, current, query) do
    # A queried root is a Build link; a bare root may redirect to Projects.
    query = if socket.assigns.url_path == "/" and current != "" and query == "", do: "view=list", else: query

    if current == query do
      socket
    else
      path = socket.assigns.url_path <> if(query == "", do: "", else: "?" <> query)
      push_patch(socket, to: path, replace: true)
    end
  end

  defp corrected_url?(params, query) do
    # `project` belongs to `AiurWeb.ProjectScope`, not the build URL state.
    sent = Map.reject(params, fn {key, value} -> key in ["ticket", "project"] or not is_binary(value) or value == "" end)
    Map.take(URI.decode_query(query), Map.keys(sent)) != sent
  end

  defp fixture_dataset(session), do: if(fixture_query_enabled?(), do: session["fixture_dataset"])
  defp fixture_query_enabled?, do: Application.get_env(:aiur, :build_fixture_query, false)

  defp load_snapshot(socket) do
    source = socket.assigns.build_source
    opts = source_opts(socket)

    case DataSource.call(source, :subscribe, [opts]) do
      :ok -> :ok
      {:error, _reason} -> Logger.warning("build home subscription unavailable")
    end

    Process.send_after(self(), :build_snapshot_timeout, @snapshot_timeout_ms)
    # The footer paints before the snapshot lands; seed it with the last daemon reading (#4915).
    socket = refresh_daemon_hint(socket)
    start_async(socket, :build_snapshot, fn -> DataSource.call(source, :snapshot, [opts]) end)
  end

  @impl true
  def handle_async(:build_snapshot, {:ok, {:ok, data}}, %{assigns: %{build_state: :loading}} = socket) do
    socket = assign(socket, build_state: :ready)
    {:noreply, if(socket.assigns.build_resynced, do: socket, else: Protocol.store(socket, data))}
  end

  def handle_async(:build_snapshot, {:ok, {:error, reason}}, %{assigns: %{build_state: :loading}} = socket),
    do: {:noreply, snapshot_unavailable(socket, reason_tag(reason))}

  def handle_async(:build_snapshot, {:exit, _reason}, %{assigns: %{build_state: :loading}} = socket),
    do: {:noreply, snapshot_unavailable(socket, "crashed")}

  def handle_async(:workflow_stages, result, socket), do: {:noreply, WorkflowStages.result(socket, result)}
  def handle_async({:queue_add, id}, result, socket), do: {:noreply, QueueAdd.result(socket, id, result)}
  def handle_async(:queue_order, result, socket), do: {:noreply, QueueOrder.result(socket, result)}

  def handle_async(:build_snapshot, _result, socket), do: {:noreply, socket}
  def handle_async({:send_status, _id, _request_id, _n} = name, result, socket), do: {:noreply, Composer.status(socket, name, result)}

  @impl true
  def handle_info(:build_snapshot_timeout, %{assigns: %{build_state: :loading}} = socket),
    do: {:noreply, socket |> cancel_async(:build_snapshot) |> snapshot_unavailable("timeout")}

  def handle_info(:workflow_stages, socket), do: {:noreply, WorkflowStages.poll(socket)}
  def handle_info(:build_daemon_hint, socket), do: {:noreply, refresh_daemon_hint(socket)}

  def handle_info({:build_changes, changes} = message, socket), do: {:noreply, socket |> Protocol.changes(changes, source_opts(socket)) |> Controls.refresh() |> Conversation.info(message)}

  def handle_info({:control_lifecycle, payload}, socket) when is_map(payload), do: {:noreply, Controls.lifecycle(socket, payload)}

  def handle_info(:fleet_changed, socket), do: {:noreply, socket |> DashboardShell.refresh_pause() |> refresh_dispatch_capacity() |> Conversation.info(:fleet_changed)}
  def handle_info({AiurWeb.FinancialData, :updated, _} = message, socket), do: {:noreply, UsageUpdates.queue(socket, message)}
  def handle_info(:build_usage_flush, socket), do: {:noreply, UsageUpdates.flush(socket)}
  def handle_info(tick, socket) when tick in [:build_usage_github_tick, :build_usage_elevenlabs_tick], do: {:noreply, UsageUpdates.tick(socket, tick)}

  def handle_info({:decision_changed, _id, _version}, socket), do: {:noreply, socket |> AwaitingCommands.refresh() |> OverrideSummary.refresh() |> CommandCard.refresh()}
  def handle_info(:awaiting_commands_tick, socket), do: {:noreply, socket |> AwaitingCommands.tick() |> OverrideSummary.refresh() |> CommandCard.refresh()}
  def handle_info({:send_status_poll, id, request_id, n}, socket), do: {:noreply, Composer.poll(socket, id, request_id, n)}
  def handle_info({:build_conversation_poll, _token} = message, socket), do: {:noreply, Conversation.info(socket, message)}
  def handle_info({:live_conversation_changed, _snapshot} = message, socket), do: {:noreply, Conversation.info(socket, message)}
  def handle_info({:live_conversation_restarted, _epoch, _now} = message, socket), do: {:noreply, Conversation.info(socket, message)}
  def handle_info({:ticket_history_updated, _} = message, socket), do: {:noreply, socket |> TicketDoc.update(message) |> Conversation.info(message)}
  def handle_info({:build_order_history_changed, _} = message, socket), do: {:noreply, TicketDoc.update(socket, message)}
  def handle_info({tag, _} = message, socket) when tag in [:conversation_events_refresh], do: {:noreply, Conversation.info(socket, message)}
  def handle_info({:github_resource_changed, _change} = message, socket), do: {:noreply, TicketDoc.update(socket, message)}
  def handle_info({:ticket_timeline_loaded, _key, _cached, _result} = message, socket), do: {:noreply, TicketDoc.update(socket, message)}
  def handle_info(message, socket), do: DashboardShell.handle_info(message, socket)

  @impl true
  def handle_event("toggle-global-pause", _params, socket), do: {:noreply, DashboardShell.toggle_pause(socket)}

  @impl true
  def handle_event("build-resync", _params, socket), do: Protocol.resync(socket, source_opts(socket))
  def handle_event("request-unit-control", params, socket), do: Controls.request(socket, params)
  def handle_event("open-conversation", params, socket), do: Controls.open_conversation(socket, params)
  def handle_event("open-ticket", params, socket), do: Ticket.open(socket, params)
  def handle_event("close-ticket", _params, socket), do: {:noreply, socket |> Conversation.clear() |> CommandCard.clear() |> TicketDoc.close() |> assign(:open_ticket, nil)}
  def handle_event("ticket-doc", params, socket), do: TicketDoc.open(socket, params)
  def handle_event("ticket-doc-close", _params, socket), do: {:noreply, TicketDoc.close(socket)}
  def handle_event("queue-add", params, socket), do: QueueAdd.open(socket, params)
  def handle_event("queue-sets", _params, socket), do: QueueOrder.sets(socket)
  def handle_event("queue-order", params, socket), do: QueueOrder.move(socket, params)
  def handle_event("conversation-page", params, socket), do: socket |> Conversation.page(params) |> command_card(params)
  def handle_event("conversation-close", params, socket), do: socket |> Conversation.close(params) |> command_card(params)
  def handle_event("send", params, socket), do: Composer.send(socket, params)

  def handle_event("answer-decision", %{"decision_id" => id, "answer" => %{"choice" => "option:" <> _} = form}, socket) when is_binary(id) do
    if writable?(socket) do
      socket = DecisionCommands.record_answer(socket, id, form, &CommandCard.reload/1)
      {reply, socket} = CommandCard.reply(socket, id)
      {:reply, reply, socket}
    else
      {:reply, %{status: "error", message: "This dashboard is read-only."}, assign(socket, :writable, false)}
    end
  end

  def handle_event("answer-decision", _params, socket),
    do: {:reply, %{status: "error", message: "The submitted answer was incomplete. Try again."}, socket}

  def handle_event("voice-availability", _params, socket), do: {:reply, Composer.voice_availability(), socket}
  def handle_event("load-earlier", params, socket), do: Protocol.earlier(socket, params, source_opts(socket))
  def handle_event("usage-watch-start", _params, socket), do: {:noreply, UsageUpdates.watch(socket, :start)}
  def handle_event("usage-watch-stop", _params, socket), do: {:noreply, UsageUpdates.watch(socket, :stop)}

  def handle_event("build:url", params, socket) when is_map(params) do
    previous = socket.assigns.url_state
    state = params |> Map.put_new("ticket", previous.ticket) |> URLState.parse()
    query = URLState.to_query(state)
    socket = assign(socket, :url_state, state)
    socket = if corrected_url?(params, query), do: push_event(socket, "build:url", %{state: state}), else: socket
    {:noreply, socket |> Controls.refresh() |> patch_url(URLState.to_query(previous), query)}
  end

  def handle_event("toggle-nav", _params, socket), do: {:noreply, NavState.toggle(socket)}

  def handle_event("restore-nav", %{"collapsed" => collapsed}, socket),
    do: {:noreply, NavState.restore(socket, collapsed)}

  def handle_event(_event, _params, socket), do: {:noreply, socket}

  defp refresh_controls(socket), do: if(connected?(socket), do: Controls.refresh(socket), else: socket)

  # Until the page holds a snapshot, its footer reads the index's daemon tick through this hint (#8247).
  defp refresh_daemon_hint(%{assigns: %{build_resynced: true}} = socket), do: socket

  defp refresh_daemon_hint(socket) do
    Process.send_after(self(), :build_daemon_hint, @daemon_hint_ms)

    case DataSource.last_daemon(socket.assigns.build_source, source_opts(socket)) do
      nil when socket.assigns.daemon_hint != nil -> socket
      daemon -> assign(socket, :daemon_hint, %{daemon: daemon, now: System.system_time(:millisecond)})
    end
  end

  defp refresh_dispatch_capacity(socket), do: assign(socket, :dispatch_capacity, Freshness.read_dispatch_capacity())

  defp source_opts(socket), do: Read.source_opts(socket)

  # Every answer re-checks the endpoint gate, not just the mount-time assign (EC-12).
  defp writable?(socket), do: socket.assigns.writable == true and EndpointConfig.get(:dashboard_writable) == true

  # The card follows the pinned conversation: loaded on its first view, cleared when it closes.
  defp command_card({:reply, reply, socket}, params) do
    cond do
      params["before"] == nil and (reply["kind"] || reply[:kind]) == "conversation" -> {:reply, reply, CommandCard.load(socket)}
      socket.assigns.conversation_ref == nil -> {:reply, reply, CommandCard.clear(socket)}
      true -> {:reply, reply, socket}
    end
  end

  defp unavailable(socket, tag) do
    Logger.warning("build home snapshot unavailable reason=#{tag}")
    assign(socket, :build_state, {:unavailable, tag})
  end

  defp snapshot_unavailable(socket, tag) do
    case DataSource.last_agents(socket.assigns.build_source, source_opts(socket)) do
      {:ok, %{sections: %{now: rows}, sources: %{agents: agents}, observed_at: observed_at}} when is_list(rows) and is_map(agents) and is_integer(observed_at) ->
        Logger.warning("build home snapshot stale reason=#{tag}")
        data = stale_agent_source(socket.assigns[:build_snapshot] || empty_snapshot(), rows, agents, tag)
        socket |> assign(:build_state, :ready) |> Protocol.store(data)

      {:error, _reason} ->
        unavailable(socket, tag)

      _invalid ->
        unavailable(socket, tag)
    end
  end

  defp empty_snapshot, do: %{"sections" => %{"now" => []}, "sources" => %{}}

  defp stale_agent_source(data, rows, source, tag) do
    sources = Map.get(data, :sources, Map.get(data, "sources", %{}))
    observed_at = Map.get(source, :observed_at) || Map.get(source, "observed_at")
    agents = source |> Map.put(:state, "stale") |> Map.put(:reason, tag) |> Map.put(:observed_at, observed_at)

    sections = Map.get(data, :sections, Map.get(data, "sections", %{}))
    sections = Map.put(sections, key_for(sections, :now), rows)
    data = Map.put(data, if(Map.has_key?(data, :sections), do: :sections, else: "sections"), sections)

    Map.put(data, if(Map.has_key?(data, :sources), do: :sources, else: "sources"), Map.put(sources, key_for(sources, :agents), agents))
  end

  defp key_for(map, key), do: if(Map.has_key?(map, Atom.to_string(key)), do: Atom.to_string(key), else: key)

  defp reason_tag(:not_wired), do: "not_wired"
  defp reason_tag(:timeout), do: "timeout"
  defp reason_tag(:epic_config_unavailable), do: "epic_config_unavailable"
  defp reason_tag(:settings_loading), do: "settings_loading"
  defp reason_tag(:index_not_running), do: "index_not_running"
  defp reason_tag(:read_failed), do: "read_failed"
  defp reason_tag(_reason), do: "unknown"
  defp state_name({:unavailable, _tag}), do: "unavailable"
  defp state_name(state), do: Atom.to_string(state)
  defp reason({:unavailable, tag}), do: tag
  defp reason(_state), do: nil

  @impl true
  def render(assigns) do
    ~H"""
    <DashboardShell.dashboard_shell route={@route} routes={RouteRegistry.routes(@analytics)}
      tracker_kind={@tracker_kind} agent_kind={@agent_kind}
      nav_collapsed={@nav_collapsed} nav_counts={@nav_counts}
      pause_state={DashboardShell.pause_state(assigns)}>
      <:status>
        <OverrideSummary.summary state={@fleet_overrides} />
        <Overview.dispatch_ceiling capacity={@dispatch_capacity} />
      </:status>
      <:sidebar><div id="bd-usage-nav" class="ax-nu" phx-update="ignore" aria-label="Usage" role="group"></div></:sidebar>
      <div id="build-root" class="bd-root" phx-hook="BuildHome" phx-update="ignore"
        data-url-state={Jason.encode!(@url_state)} data-build-state={state_name(@build_state)} data-build-reason={reason(@build_state)}
        data-daemon={@daemon_hint && Jason.encode!(@daemon_hint)}>
        <div id="bd-usage"></div><div id="bd-offline"></div><div id="bd-fh"></div>
        <div id="bd-partial" class="bd-partial" aria-live="polite"></div>
        <div class="bd-board">
        <div class="bd-toolbar"><div class="bd-bar-l" id="bd-tools-l"></div><div class="bd-filters" id="bd-filters"></div><div class="bd-bar-r" id="bd-tools"></div></div>
        <div class="bd-vpw"><div class="bd-vp" id="bd-vp">
          <div class="bd-lanes"><div class="bd-skel-lanes"><i class="bd-skel-i" style="background: var(--surface-3)"></i><i style="background: var(--surface-3)"></i><i style="background: var(--surface-3)"></i><i style="background: var(--surface-3)"></i></div></div>
          <div class="bd-skel"><i :for={_ <- 1..16}></i></div>
          <div class="bd-loading" role="status"><span class="bd-spin"></span>Loading build timeline…</div>
        </div><div class="bd-sb" id="bd-sb"><i></i></div><div class="bd-tree" id="bd-tree" hidden></div></div>
        <div class="bd-status" id="bd-status"></div>
        </div>
      </div>
    </DashboardShell.dashboard_shell>
    <div id="usage-watch" phx-hook="UsageWatch" hidden></div>
    <div class="tk-backdrop" id="tk-backdrop" phx-update="ignore">
      <div class="tk-modal" id="tk-modal" role="dialog" aria-modal="true" aria-label="Ticket context">
        <header class="tk-head" id="tk-head"></header>
        <div class="tk-body" id="tk-body"></div>
      </div>
    </div>
    """
  end
end
