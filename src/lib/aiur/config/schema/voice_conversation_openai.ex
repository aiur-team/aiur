defmodule Aiur.Config.Schema.VoiceConversationOpenAI do
  @moduledoc false
  use Ecto.Schema
  import Ecto.Changeset
  @openai_defaults VoiceConverse.ProviderConfig.default().openai
  @primary_key false
  embedded_schema do
    # @config-reference config-configuration-voice-00 voice.conversation.providers.openai.live_model
    # @config-detail voice.conversation.providers.openai.live_model | string or nil | nil | OpenAI Live model; nil uses the adapter default. |
    field(:live_model, :string)
    # @config-reference config-configuration-voice-00 voice.conversation.providers.openai.realtime_model
    # @config-detail voice.conversation.providers.openai.realtime_model | string or nil | nil | OpenAI Realtime model; nil uses the adapter default. |
    field(:realtime_model, :string)
    # @config-reference config-configuration-voice-00 voice.conversation.providers.openai.live_backend_model
    # @config-detail voice.conversation.providers.openai.live_backend_model | string | gpt-6-luna | Responses model for delegated GPT-Live work. |
    field(:live_backend_model, :string, default: @openai_defaults.live_backend_model)
    # @config-reference config-configuration-voice-00 voice.conversation.providers.openai.live_silence_ms
    # @config-detail voice.conversation.providers.openai.live_silence_ms | integer | 700 | Milliseconds of output silence before finalizing a GPT-Live transcript. |
    field(:live_silence_ms, :integer, default: @openai_defaults.live_silence_ms)
  end

  @spec changeset(struct(), map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs) do
    schema
    |> cast(attrs, [:live_model, :realtime_model, :live_backend_model, :live_silence_ms], empty_values: [])
    |> validate_required([:live_backend_model, :live_silence_ms])
    |> validate_number(:live_silence_ms, greater_than: 0, less_than_or_equal_to: 2_147_483_647)
    |> refuse_storage(attrs)
  end

  defp refuse_storage(changeset, attrs) do
    if Enum.any?([:store, "store"], &(Map.get(attrs, &1) not in [nil, false])),
      do: add_error(changeset, :store, "must be false for OpenAI voice"),
      else: changeset
  end
end
