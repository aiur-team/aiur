defmodule VoiceConverse.Provider.OpenAI.Common do
  @moduledoc false

  alias VoiceConverse.Events
  alias VoiceConverse.Provider.OpenAIRealtime.PCM

  @spec preflight(map()) :: :ok | {:error, Events.Error.t()}
  def preflight(spec) do
    if Enum.any?([:store, "store"], &(Map.get(spec, &1) not in [nil, false])) do
      {:error, Events.Error.new(:privacy_preflight_failed, "OpenAI voice requires store: false.")}
    else
      :ok
    end
  end

  @spec probe({module(), term()}) :: :ok | {:error, Events.Error.t()}
  def probe({credentials, id}) do
    case credentials.fetch(id, :probe) do
      {:ok, :present} -> :ok
      _ -> {:error, auth_error()}
    end
  rescue
    _ -> {:error, auth_error()}
  catch
    _, _ -> {:error, auth_error()}
  end

  @spec connect(module(), {module(), term()}, String.t()) :: {:ok, term()} | {:error, atom()}
  def connect(transport, {credentials, id}, url) do
    case credentials.fetch(id, :connect) do
      {:ok, key} when is_binary(key) and byte_size(key) > 0 ->
        case transport.connect(url, [{"Authorization", "Bearer " <> key}]) do
          {:ok, conn} -> {:ok, conn}
          _ -> {:error, :provider_unavailable}
        end

      _ ->
        {:error, :provider_auth}
    end
  rescue
    _ -> {:error, :provider_unavailable}
  catch
    _, _ -> {:error, :provider_unavailable}
  end

  @spec transmit(map(), [map()]) :: {:noreply, map()} | {:stop, :normal, map()}
  def transmit(state, frames) do
    Enum.reduce_while(frames, {:noreply, state}, fn frame, {:noreply, current} ->
      case current.transport.send_text(current.conn, Jason.encode!(frame)) do
        {:ok, conn} -> {:cont, {:noreply, %{current | conn: conn}}}
        _ -> {:halt, fail(current, :provider_unavailable)}
      end
    end)
  rescue
    _ -> fail(state, :provider_unavailable)
  catch
    _, _ -> fail(state, :provider_unavailable)
  end

  @spec input_audio(map(), String.t(), String.t()) :: {:noreply, map()} | {:stop, :normal, map()}
  def input_audio(state, audio, type) do
    case PCM.convert(audio, state.tail) do
      {:ok, "", tail} -> {:noreply, %{state | tail: tail}}
      {:ok, audio, tail} -> transmit(%{state | tail: tail}, [%{type: type, audio: audio}])
      {:error, _} -> fail(state, :provider_error)
    end
  end

  @spec output_audio(map(), Events.AgentAudio.t()) :: {:noreply, map()} | {:stop, :normal, map()}
  def output_audio(state, event) do
    format = state.spec.audio_out

    case PCM.output(event.data_b64, format, state.output_pcm) do
      {:ok, audio, pcm} ->
        if audio != "", do: emit(state, %{event | data_b64: audio, format: format})
        {:noreply, %{state | output_pcm: pcm}}

      {:error, _} ->
        fail(state, :provider_error)
    end
  end

  @spec enqueue(map(), term()) :: {:noreply, map()} | {:stop, :normal, map()}
  def enqueue(state, message) do
    bytes = state.queue_bytes + :erlang.external_size(message)

    if bytes <= 426_668,
      do: {:noreply, %{state | queue: [message | state.queue], queue_bytes: bytes}},
      else: fail(state, :provider_unavailable)
  end

  @spec ready(map(), (term(), map() -> tuple())) :: tuple()
  def ready(state, handle) do
    Process.cancel_timer(state.timer)
    ready = %{state | ready?: true, timer: nil, queue: [], queue_bytes: 0}

    Enum.reduce_while(Enum.reverse(state.queue), {:noreply, ready}, fn message, {:noreply, current} ->
      case handle.(message, current) do
        {:noreply, _} = result -> {:cont, result}
        stopped -> {:halt, stopped}
      end
    end)
  end

  @spec error_code(term()) :: Events.Error.code()
  def error_code(code) when code in ["invalid_api_key", "authentication_error"], do: :provider_auth
  def error_code(code) when code in ["rate_limit_exceeded", "insufficient_quota"], do: :provider_quota
  def error_code(_), do: :provider_error

  @spec fail(map(), atom()) :: {:stop, :normal, map()}
  def fail(state, code) do
    emit(state, Events.Error.new(code, "OpenAI voice session failed."))
    emit(state, %Events.Closed{reason: code})
    {:stop, :normal, state}
  end

  @spec emit(map(), Events.t()) :: term()
  def emit(state, event), do: send(state.owner, {:voice_conversation, self(), event})

  defp auth_error, do: Events.Error.new(:provider_auth, "OpenAI voice authentication failed.")
end
