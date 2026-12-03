defmodule VoiceConverse.Session.BriefingRequest do
  @moduledoc false

  alias VoiceConverse.{Drafts, Native, Ports, Tools, TranscriptStore}

  def specs(config, target) do
    if available?(config.agent_channel, target), do: [spec()], else: []
  end

  defp spec do
    %{
      name: "request_briefing",
      description:
        "When the operator asks for a fresh note, use refresh. When they ask to pause and brief them, use pause to create a draft that requires on-screen confirmation.",
      parameters: %{
        "type" => "object",
        "properties" => %{"mode" => %{"type" => "string", "enum" => ["refresh", "pause"]}},
        "required" => ["mode"],
        "additionalProperties" => false
      }
    }
  end

  def on_start(state) do
    with true <- available?(state.config.agent_channel, state.target),
         {:ok, "refresh"} <- native(["open", age(state)]) do
      {_result, state} = request(state, :refresh)
      state
    else
      _ -> state
    end
  end

  def client(state, mode) do
    {result, state} = tool(state, %{"mode" => mode})
    reply = if result.is_error, do: {:error, :unavailable}, else: {:ok, result.text}
    {:reply, reply, state}
  end

  def tool(state, %{"mode" => "refresh"}), do: request(state, :refresh)
  def tool(state, %{"mode" => "pause"}), do: request(state, :pause)
  def tool(state, _), do: {result("Choose refresh or pause.", true), state}

  def request(state, :refresh) do
    with true <- available?(state.config.agent_channel, state.target),
         {:ok, ref} <- normalize_request(call(state, :refresh)) do
      token = make_ref()
      state.schedule_after.(300_000, {:briefing_request_timeout, token})
      previous = state.live_context.briefing
      message = "Refresh requested. Continue from the current note while waiting for the agent."

      {result(message),
       Map.put(state, :briefing_request, %{token: token, ref: ref, previous: previous && previous.note_observed_at})}
    else
      _ -> {result("The agent's briefing refresh is unavailable.", true), state}
    end
  end

  def request(state, :pause) do
    with true <- available?(state.config.agent_channel, state.target),
         {:ok, text} <- native(["pause"]),
         {:ok, draft, drafts} <-
           Drafts.propose_pause(state.drafts, text, target: state.draft_target, at: DateTime.to_iso8601(state.clock.())),
         record <- Drafts.record(draft),
         :ok <- TranscriptStore.append(state.store, record) do
      state.event_broadcast.(state.subscribers, state.id, {:draft, record})
      {Tools.draft_waiting(draft.draft_id), %{state | drafts: drafts}}
    else
      _ -> {result("Unable to create a Pause and brief me draft.", true), state}
    end
  end

  def confirm(state), do: call(state, :pause)

  def timeout(%{briefing_request: %{token: token}} = state, token) do
    state = Map.delete(state, :briefing_request)

    case native(["timeout", age(state)]) do
      {:ok, text} -> context(state, text, true)
      _ -> state
    end
  end

  def timeout(state, _token), do: state

  def receipt(%{briefing_request: %{ref: ref}} = state, ref, mode) do
    case native(["queued", Atom.to_string(mode)]) do
      {:ok, text} ->
        state = if mode == :failed, do: Map.delete(state, :briefing_request), else: state
        context(state, text, mode != :checkpoint)

      _ ->
        state
    end
  end

  def receipt(state, _ref, _mode), do: state

  defp normalize_request(:ok), do: {:ok, nil}
  defp normalize_request(result), do: result

  defp context(state, text, announce?), do: VoiceConverse.LiveContext.push_update(state, text, announce?)

  defp call(state, mode),
    do: Ports.call_port(state.config.agent_channel, :request_briefing, [state.target, mode], :instruct)

  defp available?(channel, target) do
    Code.ensure_loaded?(channel) and function_exported?(channel, :request_briefing, 2) and
      supported?(Ports.call_port(channel, :capabilities, [target], :ask))
  end

  defp supported?(capabilities) when is_map(capabilities), do: Map.get(capabilities, :briefing, true)
  defp supported?(_), do: false

  defp age(%{live_context: %{briefing: %{note_observed_at: %DateTime{} = at}}} = state),
    do: state.clock.() |> DateTime.diff(at, :second) |> max(0) |> Integer.to_string()

  defp age(_state), do: "unknown"

  defp native(args) do
    with {:ok, output} <- Native.run(["briefing" | args]), do: {:ok, String.trim(output)}
  end

  defp result(text, error? \\ false), do: %{text: text, is_error: error?, end?: false}
end
