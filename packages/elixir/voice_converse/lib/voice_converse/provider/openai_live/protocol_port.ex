defmodule VoiceConverse.Provider.OpenAILive.ProtocolPort do
  @moduledoc false

  @spec open() :: {:ok, port()} | {:error, :provider_unavailable}
  def open do
    with node when is_binary(node) <- System.find_executable("node"),
         priv when is_list(priv) <- :code.priv_dir(:voice_converse) do
      script = Path.join(List.to_string(priv), "openai_live/protocol.mts")

      {:ok,
       Port.open({:spawn_executable, node}, [
         :binary,
         :exit_status,
         {:line, 524_288},
         args: [script],
         env: [{~c"OPENAI_API_KEY", false}, {~c"NODE_OPTIONS", false}]
       ])}
    else
      _ -> {:error, :provider_unavailable}
    end
  rescue
    _ -> {:error, :provider_unavailable}
  end

  @spec settings(map()) :: map()
  def settings(spec) do
    defaults = VoiceConverse.ProviderConfig.default().openai

    %{
      model: spec[:openai_model] || "gpt-live-1",
      backend_model: spec[:backend_model] || defaults.live_backend_model,
      instructions: spec.system_prompt <> "\n\n" <> spec.context,
      greeting: spec.first_message,
      voice: spec[:voice_id] || "marin",
      tools: spec.tools,
      silence_ms: spec[:silence_ms] || defaults.live_silence_ms
    }
  end

  @spec send_command(port(), map()) :: boolean()
  def send_command(port, message) do
    Port.command(port, [Jason.encode!(message), "\n"], [:nosuspend])
  rescue
    _ -> false
  end
end
