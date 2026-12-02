defmodule VoiceConverse.Provider.OpenAILive do
  @moduledoc "GPT-Live speech-to-speech provider with daemon-owned audio and credentials."

  use GenServer
  @behaviour VoiceConverse.Provider

  import VoiceConverse.Provider.OpenAI.Common, only: [emit: 2, fail: 2, transmit: 2]
  alias VoiceConverse.Events
  alias VoiceConverse.Provider.OpenAI.Common
  alias VoiceConverse.Provider.OpenAILive.ProtocolPort
  alias VoiceConverse.Provider.OpenAIRealtime.Transport

  @url "wss://api.openai.com/v1/live/sessions"

  @impl true
  def descriptor do
    %{
      id: :openai_live,
      family: :speech_to_speech,
      label: "OpenAI Live",
      modes: [:voice],
      needs: [:openai],
      base_urls: ["https://api.openai.com"],
      privacy: %{
        store: false,
        audio_stored_by_provider: false,
        deletable?: false,
        retention:
          "Live session storage is off. OpenAI abuse monitoring and delegated Responses retention can still apply."
      },
      price_hint: "USD 0.05/min plus backend model charges"
    }
  end

  @impl true
  def capabilities, do: %{events: Events.all() -- [Events.Interruption], text_only?: false, manual_truncation: false}

  @impl true
  defdelegate preflight(spec), to: Common

  @impl true
  def open(%{owner: owner, credentials: {_, _} = credentials, audio_in: :pcm_16000, audio_out: format} = spec)
      when is_pid(owner) and format in [:pcm_16000, :pcm_24000, :pcm_44100] do
    with :ok <- preflight(spec), :ok <- Common.probe(credentials) do
      GenServer.start(__MODULE__, spec)
    end
  end

  def open(_), do: {:error, Events.Error.new(:provider_error, "Invalid OpenAI Live session specification.")}

  @impl true
  def push_audio(ref, audio), do: GenServer.cast(ref, {:audio, audio})
  @impl true
  def send_context(ref, text), do: GenServer.cast(ref, %{kind: "context", text: text})
  @impl true
  def send_user_text(ref, text), do: GenServer.cast(ref, %{kind: "user", text: text})
  @impl true
  def tool_result(ref, id, result), do: GenServer.cast(ref, %{kind: "tool", id: id, result: result})
  @impl true
  def announce(ref, text, _opts), do: GenServer.cast(ref, %{kind: "announce", text: text})
  @impl true
  def close(ref), do: GenServer.cast(ref, :close)

  @impl true
  def init(spec) do
    Process.flag(:sensitive, true)
    Process.monitor(spec.owner)

    {:ok,
     %{
       owner: spec.owner,
       spec: spec,
       transport: Map.get(spec, :transport, Transport),
       conn: nil,
       port: nil,
       timer: nil,
       ready?: false,
       closing?: false,
       queue: [],
       queue_bytes: 0,
       tail: <<>>,
       output_pcm: {<<>>, 0}
     }, {:continue, :connect}}
  end

  @impl true
  def handle_continue(:connect, state) do
    case ProtocolPort.open() do
      {:ok, port} -> connect(%{state | port: port})
      {:error, code} -> fail(state, code)
    end
  end

  @impl true
  def handle_cast(:close, %{ready?: true, closing?: false} = state) do
    timer = Process.send_after(self(), :timeout, 2_000)
    transmit(%{state | closing?: true, timer: timer}, [%{type: "session.close"}])
  end

  def handle_cast(:close, %{closing?: true} = state), do: {:noreply, state}
  def handle_cast(:close, state), do: {:stop, :normal, state}
  def handle_cast(_message, %{closing?: true} = state), do: {:noreply, state}

  def handle_cast(message, %{ready?: false} = state), do: Common.enqueue(state, message)
  def handle_cast({:audio, audio}, state), do: Common.input_audio(state, audio, "session.input_audio.append")
  def handle_cast(message, state), do: command(state, message)

  @impl true
  def handle_info({:openai_realtime_transport, :text, text}, state), do: command(state, %{kind: "frame", frame: text})
  def handle_info({:openai_realtime_transport, :closed, _}, state), do: closed(state, :provider_closed)
  def handle_info({:openai_realtime_transport, :error, _}, state), do: fail(state, :provider_unavailable)
  def handle_info({port, {:exit_status, _}}, %{port: port} = state), do: fail(state, :provider_unavailable)
  def handle_info({:DOWN, _, :process, owner, _}, %{owner: owner} = state), do: handle_cast(:close, state)
  def handle_info(:timeout, %{closing?: true} = state), do: {:stop, :normal, state}
  def handle_info(:timeout, %{ready?: false} = state), do: fail(state, :provider_unavailable)

  def handle_info({port, {:data, {:eol, line}}}, %{port: port} = state) do
    case Jason.decode(line) do
      {:ok, message} -> protocol(message, state)
      _ -> fail(state, :provider_error)
    end
  end

  def handle_info({port, {:data, {:noeol, _}}}, %{port: port} = state), do: fail(state, :provider_error)
  def handle_info(_, state), do: {:noreply, state}

  @impl true
  def terminate(_reason, state) do
    if state.timer, do: Process.cancel_timer(state.timer)
    if state.conn, do: state.transport.close(state.conn)
    if state.port && Port.info(state.port), do: Port.close(state.port)
    :ok
  end

  defp connect(state) do
    case Common.connect(state.transport, state.spec.credentials, @url) do
      {:ok, conn} ->
        timer = Process.send_after(self(), :timeout, 5_000)
        command(%{state | conn: conn, timer: timer}, %{kind: "start", settings: ProtocolPort.settings(state.spec)})

      {:error, code} ->
        fail(state, code)
    end
  end

  defp command(state, message) do
    if ProtocolPort.send_command(state.port, message),
      do: {:noreply, state},
      else: fail(state, :provider_unavailable)
  end

  defp protocol(%{"kind" => "wire", "frames" => frames}, state), do: transmit(state, frames)

  defp protocol(%{"kind" => "ready", "id" => id}, %{ready?: false} = state) do
    emit(state, %Events.ProviderConversationId{id: id})
    Common.ready(state, &handle_cast/2)
  end

  defp protocol(%{"kind" => "audio", "turn" => turn, "audio" => data}, state),
    do: Common.output_audio(state, %Events.AgentAudio{turn_id: turn, data_b64: data, format: :pcm_24000})

  defp protocol(%{"kind" => "final", "turn" => turn, "text" => text}, state) do
    emit(state, %Events.AgentText{turn_id: turn, text: text, final?: true})
    {:noreply, %{state | output_pcm: {<<>>, 0}}}
  end

  defp protocol(
         %{"kind" => "timing", "turn" => turn, "text" => text, "offset_ms" => offset, "duration_ms" => duration},
         state
       ),
       do:
         event(
           state,
           Events.AgentTextTiming.from_text_deltas(text, turn_id: turn, audio_offset_ms: offset, duration_ms: duration)
         )

  defp protocol(%{"kind" => "user", "text" => text}, state),
    do: event(state, %Events.UserTranscript{text: text, final?: true})

  defp protocol(%{"kind" => "tool", "id" => id, "name" => name, "params" => params}, state),
    do: event(state, %Events.ToolCall{call_id: id, name: name, params: params})

  defp protocol(%{"kind" => "closed", "expired" => true}, state), do: closed(state, :provider_session_limit)
  defp protocol(%{"kind" => "closed"}, state), do: closed(state, :provider_closed)
  defp protocol(%{"kind" => "error"} = message, state), do: fail(state, Common.error_code(message["code"]))
  defp protocol(_, state), do: {:noreply, state}

  defp closed(state, reason) do
    emit(state, %Events.Closed{reason: reason})
    {:stop, :normal, state}
  end

  defp event(state, event) do
    emit(state, event)
    {:noreply, state}
  end
end
