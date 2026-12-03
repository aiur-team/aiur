defmodule VoiceConverse.Session.LimitTimers do
  @moduledoc false

  alias VoiceConverse.Session.Runtime

  @spec schedule(map()) :: map()
  def schedule(state) do
    max_timer = state.schedule_after.(state.config.limits.max_session_seconds * 1_000, :max_duration)
    state |> Map.put(:max_timer, max_timer) |> reset_idle()
  end

  @spec reset_idle(map()) :: map()
  def reset_idle(state) do
    Runtime.cancel_timer(state.idle_timer)
    token = make_ref()
    timeout = state.config.limits.idle_timeout_seconds * 1_000
    timer = state.schedule_after.(timeout, {:idle_timeout, token})
    %{state | idle_token: token, idle_timer: timer}
  end
end
