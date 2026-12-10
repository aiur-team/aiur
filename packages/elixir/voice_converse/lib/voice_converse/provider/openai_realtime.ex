defmodule VoiceConverse.Provider.OpenAIRealtime do
  @moduledoc "Daemon-held GA Realtime websocket adapter. No browser credentials or live test calls."
  use GenServer
  @behaviour VoiceConverse.Provider

  alias VoiceConverse.Events
  import VoiceConverse.Provider.OpenAI.Common, only: [emit: 2, fail: 2, transmit: 2]
  alias VoiceConverse.Provider.OpenAI.Common
  alias VoiceConverse.Provider.OpenAIRealtime.{Protocol, Transport}

  @impl true
  def descriptor do
    %{
      id: :openai_realtime,
      family: :speech_to_speech,
      label: "OpenAI Realtime",
      modes: [:voice],
      needs: [:openai],
      base_urls: ["https://api.openai.com"],
      privacy: %{
        audio_stored_by_provider: true,
        deletable?: false,
        retention: "OpenAI abuse-monitoring retention can apply. Realtime provides no session store setting."
      },
      price_hint: "token-priced"
    }
  end

  @impl true
  def capabilities, do: %{events: Events.all(), text_only?: false, manual_truncation: true}

  @impl true
  defdelegate preflight(spec), to: Common

  @impl true
  def open(%{owner: owner, credentials: {_, _} = credentials, audio_in: :pcm_16000, audio_out: format} = spec)
      when is_pid(owner) and format in [:pcm_16000, :pcm_24000, :pcm_44100] do
    with :ok <- preflight(spec),
         :ok <- Common.probe(credentials) do
      GenServer.start(__MODULE__, Map.put(spec, :llm, spec[:openai_model] || spec[:llm] || "gpt-realtime-2.1"))
    end
  end

  def open(_), do: {:error, Events.Error.new(:provider_error, "Invalid OpenAI Realtime session specification.")}

  @impl true
  def push_audio(ref, audio), do: GenServer.cast(ref, {:audio, audio})
  @impl true
  def send_context(ref, text), do: GenServer.cast(ref, {:context, text})
  @impl true
  def send_user_text(ref, text), do: GenServer.cast(ref, {:text, text})
  @impl true
  def tool_result(ref, id, result), do: GenServer.cast(ref, {:tool, id, result})
  @impl true
  def announce(ref, text, opts), do: GenServer.cast(ref, {:announce, text, Keyword.get(opts, :when, :idle)})
  @impl true
  def truncate(ref, id, played_ms), do: GenServer.cast(ref, {:truncate, id, played_ms})
  @impl true
  def close(ref), do: GenServer.cast(ref, :close)

  @impl true
  def init(spec) do
    Process.flag(:sensitive, true)
    Process.monitor(spec.owner)

    state = %{
      owner: spec.owner,
      spec: spec,
      transport: Map.get(spec, :transport, Transport),
      conn: nil,
      ready?: false,
      timer: nil,
      queue: [],
      queue_bytes: 0,
      tail: <<>>,
      turn: nil,
      output_pcm: {<<>>, 0},
      transcript_timing: nil,
      pending: MapSet.new(),
      tool_buffer: [],
      seen: MapSet.new(),
      responding?: false,
      cancelling?: false,
      announcements: :queue.new(),
      continuation?: false
    }

    {:ok, state, {:continue, :connect}}
  end

  @impl true
  def handle_continue(:connect, state) do
    url = "wss://api.openai.com/v1/realtime?" <> URI.encode_query(%{model: state.spec.llm})

    case Common.connect(state.transport, state.spec.credentials, url) do
      {:ok, conn} ->
        state = %{state | conn: conn, timer: Process.send_after(self(), :initialization_timeout, 5_000)}
        transmit(state, [Protocol.setup(state.spec)])

      {:error, code} ->
        fail(state, code)
    end
  end

  @impl true
  def handle_cast(:close, state), do: {:stop, :normal, state}
  def handle_cast(message, %{ready?: false} = state), do: Common.enqueue(state, message)

  def handle_cast({:audio, audio}, state), do: Common.input_audio(state, audio, "input_audio_buffer.append")

  def handle_cast({:announce, text, :now}, %{responding?: true, cancelling?: false} = state) do
    state = queue_announcement(state, text, :now)
    transmit(%{state | cancelling?: true}, [%{type: "response.cancel"}])
  end

  def handle_cast({:announce, text, when_to_speak}, state) do
    {state, frames} = state |> queue_announcement(text, when_to_speak) |> continuation()
    transmit(state, frames)
  end

  def handle_cast({:truncate, id, played_ms}, state) do
    transmit(state, [
      %{type: "conversation.item.truncate", item_id: id, content_index: 0, audio_end_ms: played_ms}
    ])
  end

  def handle_cast({:context, text}, state), do: transmit(state, [Protocol.message("system", text)])

  def handle_cast({:text, text}, state),
    do: transmit(%{state | responding?: true}, [Protocol.message("user", text), %{type: "response.create"}])

  def handle_cast({:tool, id, result}, state) do
    if MapSet.member?(state.pending, id) do
      frame = %{
        type: "conversation.item.create",
        item: %{type: "function_call_output", call_id: id, output: Jason.encode!(result)}
      }

      state = %{state | pending: MapSet.delete(state.pending, id), continuation?: true}
      {state, continuation} = continuation(state)
      transmit(state, [frame | continuation])
    else
      {:noreply, state}
    end
  end

  @impl true
  def handle_info({:openai_realtime_transport, :text, text}, state) do
    case Jason.decode(text) do
      {:ok, frame} when is_map(frame) -> frame(frame, state)
      _ -> fail(state, :provider_error)
    end
  end

  def handle_info({:openai_realtime_transport, :closed, code}, state) do
    emit(state, %Events.Closed{reason: if(state.ready?, do: {:provider_closed, code}, else: :provider_error)})
    {:stop, :normal, state}
  end

  def handle_info({:openai_realtime_transport, :closed}, state),
    do: handle_info({:openai_realtime_transport, :closed, 1000}, state)

  def handle_info({:openai_realtime_transport, :error, _}, state), do: fail(state, :provider_unavailable)
  def handle_info(:initialization_timeout, %{ready?: false} = state), do: fail(state, :provider_unavailable)
  def handle_info({:DOWN, _, :process, owner, _}, %{owner: owner} = state), do: {:stop, :normal, state}
  def handle_info(_, state), do: {:noreply, state}

  @impl true
  def terminate(_reason, state) do
    if state.timer, do: Process.cancel_timer(state.timer)
    if state.conn, do: state.transport.close(state.conn)
    :ok
  end

  defp frame(%{"type" => "session.created", "session" => %{"id" => id}}, state) when is_binary(id) do
    emit(state, %Events.ProviderConversationId{id: id})
    {:noreply, state}
  end

  defp frame(%{"type" => "session.updated"}, %{ready?: false} = state) do
    case Common.ready(state, &handle_cast/2) do
      {:noreply, state} -> greet(state)
      stopped -> stopped
    end
  end

  defp frame(%{"type" => "input_audio_buffer.speech_started"}, %{turn: turn} = state) when is_binary(turn) do
    emit(state, %Events.Interruption{turn_id: turn})
    {:noreply, %{state | turn: nil, output_pcm: {<<>>, 0}, transcript_timing: nil}}
  end

  defp frame(%{"type" => "response.output_audio_transcript.delta", "item_id" => id, "delta" => text}, state)
       when is_binary(id) and is_binary(text) do
    offset =
      case state.transcript_timing do
        {^id, offset} -> offset
        _ -> 0
      end

    duration = String.length(text) * 60

    emit(
      state,
      Events.AgentTextTiming.from_text_deltas(text, turn_id: id, audio_offset_ms: offset, duration_ms: duration)
    )

    {:noreply, %{state | transcript_timing: {id, offset + duration}}}
  end

  defp frame(%{"type" => "response.created"}, state), do: {:noreply, %{state | responding?: true}}

  defp frame(%{"type" => "response.done", "response" => %{"status" => "failed"}}, state),
    do: fail(state, :provider_error)

  defp frame(%{"type" => "response.done", "response" => %{"status" => "completed"} = response}, state) do
    case completed_tools(state) do
      {:ok, state} ->
        case Protocol.decode(%{"type" => "response.done", "response" => response}) do
          %Events.ModelUsage{} = usage -> emit(state, usage)
          _ -> :ok
        end

        {state, frames} = continuation(%{state | responding?: false, cancelling?: false, tool_buffer: []})
        transmit(state, frames)

      :invalid ->
        fail(state, :provider_error)
    end
  end

  defp frame(%{"type" => "response.done", "response" => response}, state) when is_map(response) do
    case Protocol.decode(%{"type" => "response.done", "response" => response}) do
      %Events.Interruption{} = event -> emit(state, event)
      _ -> :ok
    end

    {state, frames} = continuation(%{state | responding?: false, cancelling?: false, tool_buffer: []})
    transmit(state, frames)
  end

  defp frame(%{"type" => "response.done"}, state) do
    {state, frames} = continuation(%{state | responding?: false, cancelling?: false, tool_buffer: []})
    transmit(state, frames)
  end

  defp frame(%{"type" => "response.function_call_arguments.done"} = frame, state) do
    # Arguments-done also fires for cancelled/incomplete responses, possibly with
    # partial JSON. Parse and execute only after a successful response.done.
    if length(state.tool_buffer) < 32 and MapSet.size(state.seen) < 512 do
      {:noreply, %{state | tool_buffer: [frame | state.tool_buffer]}}
    else
      fail(state, :provider_error)
    end
  end

  defp frame(frame, state) do
    case Protocol.decode(frame) do
      %Events.Error{code: code} ->
        fail(state, code)

      %Events.AgentAudio{turn_id: id} = event ->
        pcm = if state.turn == id, do: state.output_pcm, else: {<<>>, 0}
        Common.output_audio(%{state | turn: id, output_pcm: pcm}, event)

      :invalid ->
        fail(state, :provider_error)

      :ignore ->
        {:noreply, state}

      event ->
        emit(state, event)
        {:noreply, state}
    end
  end

  defp completed_tools(state) do
    tools = state.tool_buffer |> Enum.reverse() |> Enum.map(&Protocol.decode/1)

    if Enum.all?(tools, &match?(%Events.ToolCall{}, &1)) do
      {:ok, Enum.reduce(tools, state, &deliver_tool/2)}
    else
      :invalid
    end
  end

  defp deliver_tool(%Events.ToolCall{call_id: id} = event, state) do
    if MapSet.member?(state.seen, id) do
      state
    else
      emit(state, event)
      %{state | pending: MapSet.put(state.pending, id), seen: MapSet.put(state.seen, id)}
    end
  end

  defp continuation(%{responding?: false} = state) do
    if MapSet.size(state.pending) == 0, do: next_response(state), else: {state, []}
  end

  defp continuation(state), do: {state, []}

  defp next_response(%{continuation?: true} = state),
    do: {%{state | continuation?: false, responding?: true}, [%{type: "response.create"}]}

  defp next_response(state) do
    case :queue.out(state.announcements) do
      {{:value, text}, queue} ->
        {%{state | announcements: queue, responding?: true},
         [Protocol.message("system", "Say this to the user: " <> text), %{type: "response.create"}]}

      {:empty, _} ->
        {state, []}
    end
  end

  defp queue_announcement(state, text, when_to_speak) do
    queue = state.announcements
    queue = if :queue.len(queue) == 10, do: :queue.drop(queue), else: queue
    queue = if when_to_speak == :now, do: :queue.in_r(text, queue), else: :queue.in(text, queue)
    %{state | announcements: queue}
  end

  defp greet(state) do
    if state.spec.first_message do
      transmit(%{state | responding?: true}, [
        Protocol.message("system", "Begin by saying: " <> state.spec.first_message),
        %{type: "response.create"}
      ])
    else
      {:noreply, state}
    end
  end
end
