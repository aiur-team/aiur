defmodule AiurWeb.VoiceHistoryLive do
  @moduledoc """
  Past voice conversations (MP-E6 C8-T01): a list per target at `/voice/history?target=`, and the
  full stored transcript at `/voice/history/:conversation_id`, 200 records at a time.

  The page reads the transcript store and never summarises: every record kind is shown, and a kind
  this page does not know is shown as its raw JSON line. A store that cannot be read says
  "Voice history unavailable", never the empty state. Design: `docs/design/voice-history/`.
  """
  use Phoenix.LiveView, layout: {AiurWeb.Layouts, :app}

  alias Aiur.Config.Paths
  alias Aiur.VoiceConversation
  alias AiurWeb.EndpointConfig
  alias AiurWeb.OperatorControlCenter.{AwaitingCommands, DashboardShell, NavState, Overview, RouteRegistry}
  alias AiurWeb.VoiceHistory.Records
  alias Phoenix.LiveView.JS

  @record_page 200
  @list_page 50

  @impl true
  def mount(_params, _session, socket) do
    {:ok,
     socket
     |> DashboardShell.mount()
     |> AwaitingCommands.mount(connected?(socket))
     |> assign(:current_route, RouteRegistry.current_route(:voice))
     |> assign(:tracker_kind, kind(&Aiur.Config.tracker_kind/0, "tracker unavailable"))
     |> assign(:agent_kind, kind(&Aiur.Config.agent_kind/0, "agent unavailable"))
     |> assign(state: :loading, reason: nil, target: nil, conversations: [], older: nil, conversation: nil, cursor: nil, shown: 0)
     |> assign(confirm_delete: false, delete_error: nil, deleted: nil)
     |> stream_configure(:records, dom_id: &"voice-record-#{&1.seq}")
     |> stream(:records, [])}
  end

  @impl true
  def handle_params(params, _uri, socket) do
    # The disconnected render shows the loading state, so a slow store never reads as "no past sessions".
    if connected?(socket), do: {:noreply, load(socket, socket.assigns.live_action, params)}, else: {:noreply, socket}
  end

  @impl true
  def handle_event("load_more", _params, %{assigns: %{conversation: %{conversation_id: id}, cursor: cursor}} = socket)
      when is_integer(cursor) do
    case store(:transcript_records, [id, [after: cursor, limit: @record_page]]) do
      {:ok, records, next} -> {:noreply, socket |> stream(:records, records) |> assign(cursor: next, shown: socket.assigns.shown + length(records))}
      {:error, reason} -> {:noreply, assign(socket, state: :unavailable, reason: reason)}
    end
  end

  def handle_event("load_more", _params, socket), do: {:noreply, socket}
  def handle_event("delete", _params, %{assigns: %{writable: true}} = socket), do: {:noreply, assign(socket, confirm_delete: true, delete_error: nil)}
  def handle_event("delete", _params, socket), do: {:noreply, socket}
  def handle_event("cancel_delete", _params, socket), do: {:noreply, assign(socket, :confirm_delete, false)}

  def handle_event("confirm_delete", _params, %{assigns: %{writable: true, conversation: %{conversation_id: id} = conversation}} = socket) do
    # Re-read the flag: a dashboard made read-only after mount must not delete.
    if EndpointConfig.get(:dashboard_writable) == true do
      actor = System.get_env("AIUR_DASHBOARD_USERNAME") || "operator"

      case store(:delete_transcript, [id, [confirm: id, by: actor]]) do
        :ok -> {:noreply, push_navigate(socket, to: list_path(conversation, deleted: id))}
        {:error, reason} -> {:noreply, assign(socket, confirm_delete: false, delete_error: reason)}
      end
    else
      {:noreply, assign(socket, writable: false, confirm_delete: false)}
    end
  end

  def handle_event("confirm_delete", _params, socket), do: {:noreply, assign(socket, :confirm_delete, false)}
  def handle_event("toggle-global-pause", _params, socket), do: {:noreply, DashboardShell.toggle_pause(socket)}
  def handle_event("toggle-nav", _params, socket), do: {:noreply, NavState.toggle(socket)}
  def handle_event("restore-nav", %{"collapsed" => collapsed}, socket), do: {:noreply, NavState.restore(socket, collapsed)}

  @impl true
  def handle_info({:decision_changed, _id, _version}, socket), do: {:noreply, AwaitingCommands.refresh(socket)}
  def handle_info(:awaiting_commands_tick, socket), do: {:noreply, AwaitingCommands.tick(socket)}
  def handle_info(message, socket), do: DashboardShell.handle_info(message, socket)

  defp load(socket, :index, params) do
    target = blank_to_nil(params["target"])

    case store(:list_transcripts, [[filter: %{target: target}, limit: @list_page, before: blank_to_nil(params["before"])]]) do
      {:ok, conversations, older} -> assign(socket, state: :ready, target: target, conversations: conversations, older: older, deleted: blank_to_nil(params["deleted"]))
      {:error, reason} -> assign(socket, state: :unavailable, target: target, reason: reason)
    end
  end

  defp load(socket, :show, %{"conversation_id" => id}) do
    result =
      with {:ok, conversation} <- store(:transcript, [id]),
           {:ok, records, cursor} <- store(:transcript_records, [id, [limit: @record_page]]),
           do: {:ok, conversation, records, cursor}

    case result do
      {:ok, conversation, records, cursor} ->
        socket
        |> assign(state: :ready, conversation: conversation, cursor: cursor, shown: length(records))
        |> stream(:records, records, reset: true)

      {:error, reason} when reason in [:enoent, :not_found, :invalid_conversation_id] ->
        assign(socket, state: :not_found, reason: reason)

      {:error, reason} ->
        assign(socket, state: :unavailable, reason: reason)
    end
  end

  # By name, not by closure: Dialyzer merges the closures passed to one local helper.
  defp store(function, args) do
    case Paths.voice_conversation_state_dir() do
      {:ok, root} -> apply(VoiceConversation, function, [root | args])
      {:error, reason} -> {:error, reason}
    end
  rescue
    error -> {:error, Exception.message(error)}
  end

  @impl true
  def render(assigns) do
    ~H"""
    <DashboardShell.dashboard_shell
      route={@current_route}
      routes={RouteRegistry.routes(AiurWeb.Presenter.analytics_navigation())}
      tracker_kind={@tracker_kind}
      agent_kind={@agent_kind}
      nav_collapsed={@nav_collapsed}
      nav_counts={@nav_counts}
      pause_state={DashboardShell.pause_state(assigns)}
    >
      <:banner><Overview.decisions_banner retained_counts={@retained_counts} navigate /></:banner>
      <section :if={@live_action == :index} id="voice-history" class="section-card voice-history" aria-labelledby="voice-history-title">
        <div class="voice-history__head">
          <h2 id="voice-history-title">Voice history</h2>
          <span :if={@target} class="voice-history__meta">Target {@target}</span>
        </div>
        <p :if={@deleted} role="status" class="voice-history__note">Conversation deleted.</p>
        <Records.loading :if={@state == :loading} />
        <Records.unavailable :if={@state == :unavailable} reason={@reason} />
        <div :if={@state == :ready and @conversations == []} class="aiur-empty">
          <p class="aiur-empty__title">{if @target, do: "No past sessions for this target", else: "No past sessions"}</p>
          <p class="aiur-empty__body">Conversations appear here after they start.</p>
        </div>
        <Records.list :if={@state == :ready and @conversations != []} conversations={@conversations} />
        <.link :if={@state == :ready and @older} class="aiur-button aiur-button--tool voice-history__more" patch={older_path(@target, @older)}>Older sessions</.link>
      </section>
      <section :if={@live_action == :show} id="voice-conversation" class="section-card voice-history" aria-labelledby="voice-conversation-title">
        <div class="voice-history__head">
          <h2 id="voice-conversation-title">Voice conversation</h2>
          <Records.meta :if={@conversation} conversation={@conversation} />
          <span class="voice-history__actions">
            <.link class="aiur-button aiur-button--tool" navigate={list_path(@conversation)}>All sessions</.link>
            <button :if={@writable and @state == :ready} type="button" class="aiur-button aiur-button--danger aiur-button--sm"
              phx-click="delete" disabled={is_nil(@conversation.ended_at)}>Delete</button>
          </span>
        </div>
        <p :if={@writable and @state == :ready and is_nil(@conversation.ended_at)} class="voice-history__note">End the conversation first.</p>
        <p :if={@delete_error} role="alert" class="voice-history__note">{delete_error(@delete_error)}</p>
        <dialog :if={@confirm_delete} id="voice-delete-dialog" class="aiur-dialog voice-history__dialog" open aria-modal="true"
          aria-labelledby="voice-delete-title" phx-window-keydown="cancel_delete" phx-key="Escape">
          <header class="aiur-dialog__header"><h2 class="aiur-dialog__title" id="voice-delete-title">Delete this conversation?</h2></header>
          <div class="aiur-dialog__body">
            <p>
              This removes the full transcript of {@conversation.conversation_id} from this machine.
              A record that it existed and was deleted stays. This cannot be undone.
            </p>
          </div>
          <footer class="aiur-dialog__footer">
            <button id="voice-delete-cancel" type="button" class="aiur-button aiur-button--ghost aiur-button--sm" phx-click="cancel_delete" phx-mounted={JS.focus()}>Cancel</button>
            <button id="voice-delete-confirm" type="button" class="aiur-button aiur-button--danger aiur-button--sm" phx-click="confirm_delete">Delete conversation</button>
          </footer>
        </dialog>
        <Records.loading :if={@state == :loading} />
        <Records.unavailable :if={@state == :unavailable} reason={@reason} />
        <p :if={@state == :not_found} role="alert" class="voice-history__note">No such conversation.</p>
        <p :if={@state == :ready} class="voice-history__note">Showing records 1–{@shown}.</p>
        <ol :if={@state == :ready} id="voice-records" class="aiur-chat" phx-update="stream">
          <Records.record :for={{dom_id, item} <- @streams.records} id={dom_id} record={item.record} draft_statuses={@conversation.draft_statuses} />
        </ol>
        <button :if={@state == :ready and @cursor} type="button" class="aiur-button aiur-button--tool voice-history__more" phx-click="load_more">Load more</button>
        <p :if={@state == :ready and is_nil(@cursor) and @conversation.torn_tail} role="note" class="voice-history__note">
          The last record was cut off by a crash and is not shown.
        </p>
      </section>
    </DashboardShell.dashboard_shell>
    """
  end

  defp older_path(nil, before), do: "/voice/history?" <> URI.encode_query(before: before)
  defp older_path(target, before), do: "/voice/history?" <> URI.encode_query(target: target, before: before)

  defp list_path(conversation, extra \\ []) do
    target = conversation && Records.target_id(conversation.target)
    query = if target, do: [target: target] ++ extra, else: extra
    if query == [], do: "/voice/history", else: "/voice/history?" <> URI.encode_query(query)
  end

  defp delete_error(:active_conversation), do: "End the conversation first."
  defp delete_error(reason), do: "Could not delete this conversation: #{inspect(reason)}"

  defp blank_to_nil(value) when is_binary(value) and value != "", do: value
  defp blank_to_nil(_value), do: nil

  defp kind(fun, fallback) do
    fun.() |> to_string()
  rescue
    _error -> fallback
  end
end
