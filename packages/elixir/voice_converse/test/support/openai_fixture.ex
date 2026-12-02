defmodule VoiceConverse.Testing.OpenAIFixture do
  @moduledoc false
  import ExUnit.Assertions

  defmodule Credentials do
    def fetch({owner, :openai}, :probe) do
      send(owner, :credential_probe)
      {:ok, :present}
    end

    def fetch({owner, :openai}, :connect) do
      send(owner, :credential_connect)
      Process.put(:fixture_owner, owner)
      {:ok, "openai-sentinel-key"}
    end

    def fetch(:missing, _), do: {:error, :missing}
  end

  defmodule Transport do
    def connect(url, headers) do
      owner = Process.get(:fixture_owner)
      send(owner, {:socket, url, headers})
      {:ok, owner}
    end

    def send_text(owner, text) do
      send(owner, {:wire, Jason.decode!(text)})
      {:ok, owner}
    end

    def close(owner) do
      send(owner, :closed)
      :ok
    end
  end

  def spec(overrides \\ %{}) do
    Map.merge(
      %{
        owner: self(),
        credentials: {Credentials, {self(), :openai}},
        system_prompt: "Use the listed tools.",
        context: "The run is active.",
        first_message: "Say hello and listen.",
        tools: [%{name: "get_status", description: "Read status", parameters: %{type: "object"}}],
        audio_in: :pcm_16000,
        audio_out: :pcm_44100,
        silence_ms: 200,
        transport: Transport
      },
      overrides
    )
  end

  def frame(pid, frame), do: send(pid, {:openai_realtime_transport, :text, Jason.encode!(frame)})

  def assert_no_secret(pid, sentinel) do
    refute inspect(:sys.get_state(pid)) =~ sentinel
    {:dictionary, dictionary} = Process.info(pid, :dictionary)
    refute inspect(dictionary) =~ sentinel
  end
end
