defmodule Aiur.VoiceConversation.OpenAIProvider do
  @moduledoc "Supplies the shared Executor prompt and configured voice to OpenAI Realtime."
  @behaviour VoiceConverse.Provider
  alias VoiceConverse.Providers.OpenAIRealtime

  @impl true
  defdelegate descriptor(), to: OpenAIRealtime
  @impl true
  defdelegate capabilities(), to: OpenAIRealtime

  @impl true
  def open(spec) do
    voice = spec |> Map.get(:fake, []) |> Keyword.get(:voice_id)

    spec
    |> Map.put(:voice_id, voice)
    |> Map.delete(:openai_model)
    |> Map.update(:system_prompt, Aiur.VoiceConversation.Provider.prompt(), fn prompt -> if prompt in [nil, ""], do: Aiur.VoiceConversation.Provider.prompt(), else: prompt end)
    |> OpenAIRealtime.open()
  end

  @impl true
  defdelegate push_audio(ref, audio), to: OpenAIRealtime
  @impl true
  defdelegate send_context(ref, text), to: OpenAIRealtime
  @impl true
  defdelegate send_user_text(ref, text), to: OpenAIRealtime
  @impl true
  defdelegate tool_result(ref, id, result), to: OpenAIRealtime
  @impl true
  defdelegate preflight(spec), to: OpenAIRealtime
  @impl true
  defdelegate announce(ref, text, opts), to: OpenAIRealtime
  @impl true
  defdelegate truncate(ref, id, audio_end_ms), to: OpenAIRealtime
  @impl true
  defdelegate close(ref), to: OpenAIRealtime
end
