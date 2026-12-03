defmodule ConsumerFakeProvider do
  @behaviour VoiceConverse.Provider
  alias VoiceConverse.Events
  def descriptor, do: %{id: :consumer_fake, family: :speech_to_speech, label: "Consumer fake", modes: [:text], needs: [], privacy: %{audio_stored_by_provider: false, deletable?: true}}
  def capabilities, do: %{events: Events.all(), text_only?: false, client_parts: [], manual_truncation: true}
  def preflight(_spec), do: :ok
  def open(%{owner: owner} = spec) do
    ref = spawn_link(fn -> provider_loop(owner, spec) end)
    {:ok, ref}
  end
  defp provider_loop(owner, spec) do
    send(owner, {:voice_conversation, self(), %Events.ProviderConversationId{id: "consumer-provider"}})
    receive do
      :stop -> :ok
    after
      60_000 -> provider_loop(owner, spec)
    end
  end
  def push_audio(_ref, _audio), do: :ok
  def send_context(_ref, _text), do: :ok
  def send_user_text(_ref, _text), do: :ok
  def tool_result(_ref, _id, _result), do: :ok
  def announce(_ref, _text, _opts), do: :ok
  def truncate(_ref, _turn, _played), do: :ok
  def close(ref), do: Process.exit(ref, :normal)
  def render_speech(_spec), do: {:error, Events.Error.new(:provider_error, "unused")}
end

defmodule ConsumerCredentials do
  @behaviour VoiceConverse.Ports.Credentials
  def fetch(_provider, _purpose), do: {:ok, "test"}
end

defmodule ConsumerBriefing do
  @behaviour VoiceConverse.Ports.BriefingSource
  def describe_target(target), do: %{id: target.id, kind: :fake, title: "Consumer"}
  def brief(_target), do: {:ok, %VoiceConverse.Briefing{}}
  def details(_target, _section, _opts), do: {:ok, ""}
  def sections(_target), do: []
  def subscribe(_target, _pid), do: :unsupported
  def alive?(_target), do: true
end

root = Path.join(System.tmp_dir!(), "voice-converse-consumer-#{System.unique_integer([:positive])}")
{:ok, config} = VoiceConverse.Config.new(name: ConsumerVoice, transcript_root: root, credentials: ConsumerCredentials, briefing_source: ConsumerBriefing, provider: ConsumerFakeProvider, llm: "consumer-smoke", cloud_disclosure_accepted: true)
{:ok, instance} = Supervisor.start_link([VoiceConverse.child_spec(config)], strategy: :one_for_one)
{:ok, id} = VoiceConverse.start_session(ConsumerVoice, %{id: "consumer-smoke"}, client: self())
receive do
  {:voice_conversation_state, ^id, :listening} -> :ok
after
  5_000 -> raise "fake-provider session did not become ready"
end
:ok = VoiceConverse.end_session(ConsumerVoice, id)
Supervisor.stop(instance)
File.rm_rf!(root)
