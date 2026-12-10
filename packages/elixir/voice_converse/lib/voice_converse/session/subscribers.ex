defmodule VoiceConverse.Session.Subscribers do
  @moduledoc false
  alias VoiceConverse.Session.Runtime

  @spec add(map(), pid()) :: map()
  def add(state, subscriber) do
    state = remove(state, subscriber)
    Runtime.cancel_timer(state.transport_timer)

    %{
      state
      | subscribers: Map.put(state.subscribers, subscriber, Process.monitor(subscriber)),
        transport_token: nil,
        transport_timer: nil
    }
  end

  @spec remove(map(), pid()) :: map()
  def remove(state, subscriber) do
    case Map.pop(state.subscribers, subscriber) do
      {nil, _} ->
        state

      {monitor, subscribers} ->
        Process.demonitor(monitor, [:flush])
        state = %{state | subscribers: subscribers}

        if map_size(subscribers) == 0 do
          token = make_ref()
          timer = state.schedule_after.(10_000, {:transport_grace, token})
          %{state | transport_token: token, transport_timer: timer}
        else
          state
        end
    end
  end
end
