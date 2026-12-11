defmodule AiurWeb.Streamdeck.Deck.Chat do
  @moduledoc "Owner-process conversation tail, subscriptions and bounded refresh."
  import AiurWeb.Streamdeck.Deck.ChatOwner, only: [assign: 2]
  require Logger
  alias Aiur.Conversation.History
  alias AiurWeb.Build.{ConversationEvents, ConversationPayload, ConversationSource, Payload}
  alias AiurWeb.Streamdeck.Deck.{ChatOwner, ChatPage}

  @spec init(ChatOwner.socket()) :: ChatOwner.socket()
  def init(socket), do: assign(socket, deck_chat: nil, deck_chat_view: nil)

  @spec open(ChatOwner.socket(), String.t()) :: ChatOwner.socket()
  def open(socket, id) do
    socket = clear(socket)
    state = %{source: ConversationSource.source(), ref: %{id: id}, last: nil, latest: nil, entries: [], breakpoints: [], timer: nil, token: make_ref(), dirty: false, polls: 0, subscribed: false}
    nav = %{socket.assigns.deck_nav | chat: nil, selected: id, scroll: 0}
    socket |> assign(deck_chat: state, deck_nav: nav) |> refresh(true) |> schedule()
  end

  @spec clear(ChatOwner.socket()) :: ChatOwner.socket()
  def clear(socket) do
    if state = socket.assigns[:deck_chat] do
      call(state, :unsubscribe, [state.ref])
      if state.timer, do: Process.cancel_timer(state.timer)
    end

    nav = socket.assigns.deck_nav
    socket |> init() |> assign(deck_nav: %{nav | chat: nil, surface: if(nav.surface == :chat, do: :grid, else: nav.surface)})
  end

  @spec info(ChatOwner.socket(), term()) :: ChatOwner.socket()
  def info(%{assigns: %{deck_chat: nil}} = socket, _), do: socket

  def info(socket, {:deck_chat_tick, token}) do
    state = socket.assigns.deck_chat

    if state.token == token do
      poll? = state.polls >= 3
      socket = assign(socket, deck_chat: %{state | timer: nil, polls: if(poll?, do: 0, else: state.polls + 1)})
      socket = if state.dirty or poll?, do: refresh(socket, poll?), else: socket
      schedule(socket)
    else
      socket
    end
  end

  def info(socket, {:live_conversation_changed, snapshot}) do
    state = socket.assigns.deck_chat
    if is_binary(state.ref[:handle]) and snapshot[:generation_handle] == state.ref[:handle], do: assign(socket, deck_chat: %{state | dirty: true}), else: socket
  end

  def info(socket, {:live_conversation_restarted, _, _}) do
    state = socket.assigns.deck_chat
    assign(socket, deck_chat: %{state | dirty: true, polls: 3})
  end

  @spec reload(ChatOwner.socket()) :: ChatOwner.socket()
  def reload(socket) do
    state = socket.assigns.deck_chat
    nav = socket.assigns.deck_nav
    socket |> assign(deck_chat: %{state | last: nil, latest: nil, entries: []}, deck_nav: %{nav | chat: nil, scroll: 0}) |> refresh(true)
  end

  defp refresh(socket, prepare?) do
    state = socket.assigns.deck_chat

    with {:ok, ref} <- if(prepare?, do: call(state, :prepare, [state.ref]), else: {:ok, state.ref}),
         :ok <- resubscribe(state, ref) do
      state = %{state | ref: ref, subscribed: true, dirty: false}
      socket = assign(socket, deck_chat: state)

      read_update(socket, state)
    else
      error -> unavailable(socket, {:refresh, error})
    end
  end

  defp read_update(socket, state) do
    with {:ok, view, reset?} <- tail(state),
         :ok <- Payload.validate(%{v: 1, kind: "conversation-append", id: state.ref.id, entries: view.entries, gap: false}) do
      incoming = Enum.map(view.entries, &mask_entry/1)
      breakpoints = read_breakpoints(state, if(Map.get(view, :more?, false), do: [], else: view.entries))
      socket = assign(socket, deck_chat: %{state | breakpoints: breakpoints})
      socket = ChatPage.retain(socket, view, if(reset?, do: :reset, else: :tail))
      state = socket.assigns.deck_chat
      latest = List.last(incoming) || if(reset?, do: nil, else: state.latest)
      last = view[:last] || if(reset?, do: nil, else: state.last)
      socket |> assign(deck_chat: %{state | last: last, latest: latest}) |> push_view(view, latest)
    else
      error -> unavailable(socket, {:read, error})
    end
  end

  @spec mask_entry(map()) :: map()
  def mask_entry(entry) do
    # Every text field a row carries (summary, status, file, diff lines) can echo the raw command.
    Map.new(entry, fn
      {key, value} when key in [:id, :k, :at] -> {key, value}
      {:lines, lines} when is_list(lines) -> {:lines, Enum.map(lines, fn line -> Enum.map(line, &mask_text/1) end)}
      {key, value} -> {key, mask_text(value)}
    end)
  end

  defp mask_text(text) when is_binary(text), do: History.mask_for(%{body: text}, {:device, "streamdeck"}).body
  defp mask_text(value), do: value

  defp tail(state) do
    case call(state, :tail, [state.ref, state.last]) do
      {:error, :reset} ->
        case call(state, :tail, [state.ref, nil]) do
          {:ok, view} -> {:ok, view, true}
          error -> error
        end

      {:ok, view} ->
        {:ok, view, false}

      error ->
        error
    end
  end

  @doc false
  @spec read_breakpoints(map(), [map()]) :: [map()]
  def read_breakpoints(state, transcript) do
    case call(state, :events, [state.ref]) do
      {:ok, %{log: {:ok, rows}} = facts} ->
        ConversationEvents.breakpoints(rows, state.ref.id, ConversationEvents.progress_index(facts[:history]), transcript)
        |> Enum.map(fn bp -> %{id: "bp:#{bp.source_id}:#{bp.kind}", k: "milestone", at: bp.at, label: bp.label, text: bp.label, detail: bp.detail} end)

      _ ->
        []
    end
  end

  defp unavailable(socket, reason) do
    state = socket.assigns.deck_chat
    # Log the transition only; a failing source would otherwise repeat on every poll.
    if socket.assigns[:deck_chat_view]["state"] != "unavailable", do: Logger.warning("streamdeck chat unavailable ticket=#{state.ref.id} reason=#{inspect(reason, limit: 20, printable_limit: 200)}")
    push_view(socket, %{state: :unavailable, observed_at: nil}, state.latest)
  end

  defp resubscribe(state, ref) do
    if not state.subscribed or state.ref[:handle] != ref[:handle] do
      call(state, :unsubscribe, [state.ref])
      call(state, :subscribe, [ref])
    else
      :ok
    end
  end

  defp push_view(socket, view, latest) do
    state = socket.assigns.deck_chat
    # Entries come only from the shared source's allowlisted wire projection.
    message = Payload.scrub(%{v: 1, kind: "chat", id: state.ref.id, state: view.state, observed_at: ConversationPayload.millis(view[:observed_at]), latest: latest})
    ChatOwner.publish(socket, message)
  end

  defp schedule(socket) do
    state = socket.assigns.deck_chat
    timer = Process.send_after(self(), {:deck_chat_tick, state.token}, 250)
    assign(socket, deck_chat: %{state | timer: timer})
  end

  defp call(state, function, args), do: ConversationSource.call(state.source, function, args)
end
