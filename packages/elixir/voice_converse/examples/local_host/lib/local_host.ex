defmodule LocalHost do
  @moduledoc "Standalone example settings, independent of any parent application."
  def path(file), do: Path.join(Application.fetch_env!(:local_host, :root), file)

  def voice_config do
    provider_name = Application.fetch_env!(:local_host, :provider)
    provider = provider(provider_name)
    model = Application.fetch_env!(:local_host, :llm)

    VoiceConverse.Config.new(
      name: LocalHost.Voice,
      transcript_root: path("transcripts"),
      credentials: LocalHost.Credentials,
      token_issuer: VoiceConverse.TokenIssuer.Hmac,
      briefing_source: LocalHost.BriefingSource,
      agent_channel: LocalHost.AgentChannel,
      provider: provider,
      roles: [
        %{
          id: "executor",
          title: "Local assistant",
          prompt:
            "Answer from the briefing. Use propose_instruction for changes; wait for client confirmation."
        }
      ],
      llm: model,
      providers:
        if(provider_name == "openai_live", do: %{openai: %{live_model: model}}, else: nil),
      cloud_disclosure_accepted:
        provider_name == "fake" or Application.fetch_env!(:local_host, :cloud_disclosure_accepted)
    )
  end

  defp provider("fake"),
    do:
      {VoiceConverse.Testing.FakeProvider,
       [script: [%VoiceConverse.Events.ProviderConversationId{id: "local-fake"}]]}

  defp provider(name) when name in ["openai", "openai_realtime"],
    do: VoiceConverse.Providers.OpenAIRealtime

  defp provider("openai_live"), do: VoiceConverse.Provider.OpenAILive
  defp provider("elevenlabs"), do: LocalHost.ElevenLabs

  defp provider(_name),
    do: raise(ArgumentError, "provider must be fake, openai_live, openai_realtime, or elevenlabs")
end
