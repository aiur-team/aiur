defmodule VoiceConverse.Session.UsageLifecycle do
  @moduledoc false
  alias VoiceConverse.{Events, Session.Runtime, Usage}

  @spec audio(pid(), String.t(), map()) :: GenServer.on_cast()
  def audio(session, audio_b64, state) do
    case Usage.add_audio(state.usage, :input, :pcm_16000, audio_b64) do
      {:ok, usage} -> {:noreply, Runtime.enqueue_audio(session, %{state | usage: usage}, audio_b64, 8)}
      {:error, _} -> {:noreply, state}
    end
  end

  @spec add_model(map(), Usage.model_delta()) :: {:ok, map()} | {:error, :invalid_model_usage}
  def add_model(state, delta) do
    with {:ok, usage} <- Usage.add_model_delta(state.usage, delta), do: {:ok, %{state | usage: usage}}
  end

  @spec awaiting_turn(map()) :: map()
  def awaiting_turn(state), do: Map.put(state, :awaiting_turn_usage?, true)

  @spec broadcast(map(), :turn_end | :session_end) :: :ok
  def broadcast(state, boundary) do
    snapshot = state.usage |> Usage.snapshot() |> Map.new(fn {key, value} -> {to_string(key), value} end)
    state.event_broadcast.(state.subscribers, state.id, %Events.Usage{snapshot: snapshot, boundary: boundary})
  end
end
