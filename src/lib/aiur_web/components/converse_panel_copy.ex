defmodule AiurWeb.Components.ConversePanelCopy do
  @moduledoc "State copy and typed retry policy for the dashboard conversation panel."

  @states %{
    connecting: "Connecting to the voice assistant…",
    listening: "Listening. You can speak now.",
    thinking: "The assistant is preparing a reply…",
    speaking: "The assistant is speaking. You can interrupt by speaking.",
    interrupted: "Playback stopped because you spoke.",
    consulting: "Asking the agent. The question is visible to the agent; you can keep talking.",
    reconnecting: "Reconnecting. Your transcript so far is saved.",
    error: "The conversation encountered an error. Your transcript remains visible.",
    ended: "The conversation has ended.",
    unknown: "Conversation state unknown. Your transcript remains visible."
  }

  @reasons %{
    "voice.ended.user" => "You ended the conversation.",
    "voice.ended.idle" => "The conversation ended after inactivity.",
    "voice.ended.max_duration" => "The conversation reached its time limit.",
    "voice.ended.target_gone" => "This target is no longer available.",
    "voice.ended.capability_lost" => "Voice conversation is no longer available.",
    "voice.ended.auth_changed" => "Your access changed. Reload the dashboard before starting again.",
    "voice.ended.cost_cap" => "The daily conversation cap has been reached.",
    "voice.ended.daemon_restart" => "The conversation ended when Aiur restarted.",
    "voice.error.provider_quota" => "The voice provider quota has been reached.",
    "voice.error.provider_auth" => "The voice provider rejected its credentials. Check provider setup.",
    "voice.error.provider_unavailable" => "The voice provider is unavailable. Try again later.",
    "voice.error.provider_error" => "The voice provider could not continue the conversation.",
    "voice.error.transport_lost" => "The connection was lost. You can retry.",
    "voice.error.privacy_preflight" => "Provider privacy checks failed. Check provider privacy settings.",
    "voice.error.capacity" => "Conversation capacity has been reached. Try again later.",
    "voice.unavailable.unconfigured" => "Converse is not configured. Check voice conversation settings.",
    "voice.unavailable.not_installed" => "Converse is not installed in this Aiur.",
    "voice.unavailable.read_only" => "This dashboard is read only. Converse requires write access.",
    "voice.error.target" => "This conversation target is unavailable. Choose an active target.",
    "voice.error.client" => "The conversation request could not be accepted. You can retry.",
    "voice.error.permission_denied" => "Microphone permission was denied. Allow microphone access in browser settings. Typing still works in the message composer.",
    "voice.error.no_device" => "No microphone is available. Connect a microphone or type in the message composer.",
    "voice.error.unknown" => "The conversation could not continue for an unknown reason. You can retry."
  }

  @spec client() :: map()
  def client do
    %{
      states: @states,
      reasons:
        Map.new(VoiceConverse.ClientErrors.table(), fn row ->
          {row.code, %{copy_key: row.copy_key, retry: row.retry, text: Map.fetch!(@reasons, row.copy_key)}}
        end)
    }
  end
end
