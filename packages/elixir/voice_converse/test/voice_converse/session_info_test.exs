defmodule VoiceConverse.SessionInfoTest do
  use ExUnit.Case, async: false

  alias VoiceConverse.{Config, Events}
  alias VoiceConverse.Testing.{FakeBriefingSource, FakeProvider, StaticCredentials}

  setup do
    root = Path.join(System.tmp_dir!(), "voice_converse_session_info_#{System.unique_integer([:positive])}")
    name = Module.concat([VoiceConverse, "SessionInfoTest#{System.unique_integer([:positive])}"])
    File.mkdir_p!(root)
    File.chmod!(root, 0o700)
    StaticCredentials.put(%{fake: "test-secret"})
    on_exit(fn -> VoiceConverse.TestCleanup.rm_rf!(root) end)

    {:ok, config} =
      Config.new(
        name: name,
        transcript_root: root,
        credentials: StaticCredentials,
        briefing_source: FakeBriefingSource,
        provider: {FakeProvider, []},
        llm: "test-model",
        cloud_disclosure_accepted: true
      )

    start_supervised!(VoiceConverse.child_spec(config))
    %{name: name}
  end

  test "session status is sent after provider startup and after usage at each assistant turn", %{name: name} do
    {:ok, id} =
      VoiceConverse.start_session(name, %{id: "target"},
        client: self(),
        provider: {FakeProvider, [script: [%Events.ProviderConversationId{id: "provider-session"}]]}
      )

    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:voice_conversation_state, ^id, :listening}
    assert_receive {:voice_conversation, ^id, {:session_info, initial}}
    assert initial.option_id == "fake"
    assert initial.label == "Fake"
    assert initial.interruption_supported
    assert is_integer(initial.session_seconds_left)
    assert initial.minutes_left_today == 60

    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)

    :ok =
      FakeProvider.emit(:sys.get_state(session).provider_ref, %Events.AgentText{
        turn_id: "turn-1",
        text: "hello",
        final?: true
      })

    assert_receive {:voice_conversation, ^id, %Events.AgentText{final?: true}}
    assert_receive {:voice_conversation, ^id, %Events.Usage{boundary: :turn_end}}
    assert_receive {:voice_conversation, ^id, {:session_info, after_turn}}
    assert after_turn.option_id == initial.option_id
    assert after_turn.label == initial.label
  end
end
