defmodule VoiceConverse.SessionTest do
  use ExUnit.Case, async: false

  alias VoiceConverse.{Config, Events, TranscriptStore}
  alias VoiceConverse.Testing.{FakeBriefingSource, FakeProvider, StaticCredentials}

  setup do
    root = Path.join(System.tmp_dir!(), "voice_converse_session_#{System.unique_integer([:positive])}")
    name = Module.concat([VoiceConverse, "SessionTest#{System.unique_integer([:positive])}"])
    File.mkdir_p!(root)
    File.chmod!(root, 0o700)
    StaticCredentials.put(%{fake: "test-secret"})
    on_exit(fn -> VoiceConverse.TestCleanup.rm_rf!(root) end)
    %{root: root, name: name}
  end

  test "a session cannot start until the operator chooses an llm", %{root: root, name: name} do
    config = config!(root, name, llm: nil)
    start_instance(config)

    assert {:error, :llm} = VoiceConverse.start_session(name, %{id: "target", describe_exit: true}, [])
  end

  test "a session cannot start until the operator accepts the cloud disclosure", %{root: root, name: name} do
    config = config!(root, name, cloud_disclosure_accepted: nil)
    start_instance(config)

    assert {:error, :cloud_disclosure_accepted} = VoiceConverse.start_session(name, %{id: "target"}, [])
  end

  test "session status is sent after provider startup and each assistant turn", %{root: root, name: name} do
    start_instance(config!(root, name))
    {:ok, id} = start!(name)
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
    assert_receive {:voice_conversation, ^id, {:session_info, after_turn}}
    assert after_turn.option_id == initial.option_id
    assert after_turn.label == initial.label
  end

  test "a final user turn is durable before a subscriber receives it", %{root: root, name: name} do
    config = config!(root, name)
    start_instance(config)
    test_pid = self()

    event_broadcast = fn subscribers, id, event ->
      if match?(%Events.UserTranscript{final?: true}, event) do
        send(test_pid, {:final_turn_ready_to_broadcast, id})

        receive do
          :release_final_turn_broadcast -> :ok
        end
      end

      Enum.each(Map.keys(subscribers), &send(&1, {:voice_conversation, id, event}))
    end

    {:ok, id} = start!(name, event_broadcast: event_broadcast)
    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:voice_conversation_state, ^id, :listening}

    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)
    :ok = FakeProvider.emit(:sys.get_state(session).provider_ref, %Events.UserTranscript{text: "hello", final?: true})

    assert_receive {:final_turn_ready_to_broadcast, ^id}
    assert {:ok, records, _meta} = TranscriptStore.read(root, id)
    assert Enum.any?(records, &(&1["type"] == "user_turn" and &1["text"] == "hello"))
    send(session, :release_final_turn_broadcast)
    assert_receive {:voice_conversation, ^id, %Events.UserTranscript{final?: true}}
  end

  test "broadcasts cumulative usage at completed turns and before the terminal event", %{root: root, name: name} do
    config = config!(root, name)
    start_instance(config)
    {:ok, id} = start!(name)
    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:voice_conversation_state, ^id, :listening}
    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)
    provider = :sys.get_state(session).provider_ref

    :ok = VoiceConverse.push_audio(name, id, Base.encode64(:binary.copy(<<0, 0>>, 16_000)))

    :ok =
      FakeProvider.emit(provider, %Events.AgentAudio{
        turn_id: "turn-1",
        format: :pcm_16000,
        data_b64: Base.encode64(:binary.copy(<<0, 0>>, 8_000))
      })

    assert_receive {:voice_conversation, ^id, %Events.AgentAudio{turn_id: "turn-1", format: :pcm_16000}}

    :ok = FakeProvider.emit(provider, %Events.ModelUsage{delta: %{input_tokens: 9, output_tokens: 3, total_tokens: 12}})
    :ok = FakeProvider.emit(provider, %Events.AgentText{turn_id: "turn-1", text: "done", final?: true})

    assert_receive {:voice_conversation, ^id, %Events.Usage{snapshot: turn_usage, boundary: :turn_end}}, 1_000
    assert turn_usage["session_id"] == id
    assert turn_usage["input_audio_seconds"] == 1.0
    assert turn_usage["output_audio_seconds"] == 0.5
    assert turn_usage["input_tokens"] == 9
    assert turn_usage["output_tokens"] == 3
    assert turn_usage["total_tokens"] == 12
    :ok = VoiceConverse.end_session(name, id)
    assert_receive {:voice_conversation, ^id, %Events.Usage{snapshot: session_usage, boundary: :session_end}}, 1_000
    assert session_usage == turn_usage
    assert_receive {:voice_conversation, ^id, {:ended, :user_end}}, 1_000
  end

  test "no-transcript session enqueues and deletes its provider conversation", %{root: root, name: name} do
    StaticCredentials.put(%{fake: "test-secret", elevenlabs: "test-cleanup-secret"})
    parent = self()

    config =
      config!(root, name,
        transcript: :none,
        transcript_root: nil,
        cleanup_root: root,
        provider_cleanup: true
      )

    http = fn url, _opts ->
      send(parent, {:deleted, url})
      {:ok, 204, ""}
    end

    config = %{config | cleanup_options: [http: http]}

    start_instance(config)
    {:ok, id} = start!(name)
    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:voice_conversation_state, ^id, :listening}
    {:ok, _session} = VoiceConverse.SessionRegistry.lookup(name, id)
    :ok = VoiceConverse.end_session(name, id)

    assert_receive {:deleted, "https://api.elevenlabs.io/v1/convai/conversations/provider-session"}
    assert TranscriptStore.mode(:none) == :none
    refute File.exists?(Path.join(root, id <> ".ndjson"))
    queue = Path.join(root, "provider-cleanup.ndjson")
    assert_eventually(fn -> String.contains?(File.read!(queue), "\"op\":\"done\"") end)
    assert File.exists?(queue)

    assert Enum.map(File.read!(queue) |> String.split("\n", trim: true) |> Enum.map(&Jason.decode!/1), & &1["op"]) == [
             "enqueue",
             "done"
           ]
  end

  test "audio and partial text are broadcast but never stored", %{root: root, name: name} do
    config = config!(root, name)
    start_instance(config)
    {:ok, id} = start!(name)
    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:voice_conversation_state, ^id, :listening}

    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)
    provider = :sys.get_state(session).provider_ref
    :ok = FakeProvider.emit(provider, %Events.UserTranscript{text: "partial secret", final?: false})
    :ok = FakeProvider.emit(provider, %Events.AgentText{turn_id: "a", text: "partial reply", final?: false})
    :ok = FakeProvider.emit(provider, %Events.AgentAudio{turn_id: "a", format: :pcm_16000, data_b64: "c2VjcmV0"})

    assert_receive {:voice_conversation, ^id, %Events.UserTranscript{final?: false}}
    assert_receive {:voice_conversation, ^id, %Events.AgentText{final?: false}}
    assert_receive {:voice_conversation, ^id, %Events.AgentAudio{}}
    assert {:ok, records, _meta} = TranscriptStore.read(root, id)

    refute Enum.any?(records, fn record ->
             record["text"] in ["partial secret", "partial reply"] or Map.has_key?(record, "data_b64")
           end)
  end

  test "a zero daily cap refuses before the provider opens", %{root: root, name: name} do
    config = config!(root, name, limits: %{daily_minutes_cap: 0})
    start_instance(config)

    assert {:error, :cost_cap} = VoiceConverse.start_session(name, %{id: "target"}, [])
  end

  test "a daily cap reached during a session ends at the next final turn", %{root: root, name: name} do
    config = config!(root, name, limits: %{daily_minutes_cap: 1})
    start_instance(config)
    started_at = ~U[2026-10-25 12:00:00Z]
    clock = advancing_clock(started_at, DateTime.add(started_at, 61, :second))
    {:ok, id} = start!(name, clock: clock)
    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:voice_conversation_state, ^id, :listening}

    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)

    :ok =
      FakeProvider.emit(:sys.get_state(session).provider_ref, %Events.UserTranscript{text: "one more", final?: true})

    assert_receive {:voice_conversation, ^id, %Events.UserTranscript{final?: true}}
    assert_receive {:voice_conversation, ^id, {:ended, :cost_cap}}, 1_000
    assert {:ok, records, _meta} = TranscriptStore.read(root, id)
    assert Enum.any?(records, &(&1["type"] == "user_turn" and &1["text"] == "one more"))
  end

  test "a failed preflight never opens the provider", %{root: root, name: name} do
    config = config!(root, name)
    start_instance(config)

    assert {:error, :privacy_preflight_failed} =
             VoiceConverse.start_session(name, %{id: "target"},
               provider: {FakeProvider, [observer: self(), preflight_error: Events.Error.new(:provider_error, "no")]}
             )

    assert_receive {:fake_provider, :preflight}
    refute_receive {:fake_provider, :open}
  end

  test "a provider start failure writes session_ended exactly once", %{root: root, name: name} do
    config = config!(root, name)
    start_instance(config)

    assert {:error, :provider_error} =
             VoiceConverse.start_session(name, %{id: "target"},
               provider: {FakeProvider, [open_error: Events.Error.new(:provider_error, "no")]}
             )

    assert_eventually(fn -> length(Path.wildcard(Path.join(root, "vc_*.ndjson"))) == 1 end)
    [path] = Path.wildcard(Path.join(root, "vc_*.ndjson"))
    id = path |> Path.basename(".ndjson")
    assert {:ok, records, _meta} = TranscriptStore.read(root, id)
    assert Enum.count(records, &(&1["type"] == "session_ended" and &1["reason"] == "provider_error")) == 1
  end

  test "provider id is durable before the listening state", %{root: root, name: name} do
    config = config!(root, name)
    start_instance(config)
    {:ok, id} = start!(name)

    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:voice_conversation_state, ^id, :listening}
    assert {:ok, records, _meta} = TranscriptStore.read(root, id)

    assert Enum.any?(records, fn record ->
             record["type"] == "provider_conversation" and record["id"] == "provider-session"
           end)
  end

  test "idle and maximum-duration timers persist their end records before cleanup", %{root: root, name: name} do
    config = config!(root, name, limits: %{max_sessions: 2})
    start_instance(config)
    {:ok, idle_id} = start!(name)
    assert_receive {:voice_conversation_state, ^idle_id, :connecting}
    assert_receive {:voice_conversation_state, ^idle_id, :listening}
    {:ok, idle_session} = VoiceConverse.SessionRegistry.lookup(name, idle_id)
    send(idle_session, {:idle_timeout, :sys.get_state(idle_session).idle_token})
    assert_receive {:voice_conversation, ^idle_id, {:ended, :idle_timeout}}, 1_000
    assert_end_and_cleanup(root, idle_id, "idle_timeout")

    {:ok, max_id} = start!(name)
    assert_receive {:voice_conversation_state, ^max_id, :connecting}
    assert_receive {:voice_conversation_state, ^max_id, :listening}
    {:ok, max_session} = VoiceConverse.SessionRegistry.lookup(name, max_id)
    send(max_session, :max_duration)
    assert_receive {:voice_conversation, ^max_id, {:ended, :max_duration}}, 1_000
    assert_end_and_cleanup(root, max_id, "max_duration")
  end

  test "end broadcast follows the durable session and cleanup records", %{root: root, name: name} do
    config = config!(root, name)
    start_instance(config)
    test_pid = self()

    event_broadcast = fn subscribers, id, event ->
      if event == {:ended, :user_end}, do: send(test_pid, {:end_ready_to_broadcast, id})
      Enum.each(Map.keys(subscribers), &send(&1, {:voice_conversation, id, event}))
    end

    {:ok, id} = start!(name, event_broadcast: event_broadcast)
    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:voice_conversation_state, ^id, :listening}
    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)
    monitor = Process.monitor(session)
    assert :ok = VoiceConverse.end_session(name, id)
    # The session sends end_ready_to_broadcast before it exits, so after DOWN the message is already here.
    assert_receive {:DOWN, ^monitor, :process, ^session, :normal}, 1_000
    assert_received {:end_ready_to_broadcast, ^id}
    assert_end_and_cleanup(root, id, "user_end")
  end

  test "a failed cleanup marker append does not broadcast ended", %{root: root, name: name} do
    StaticCredentials.put(%{fake: "test-secret", elevenlabs: "test-cleanup-secret"})
    config = config!(root, name, provider_cleanup: true)
    start_instance(config)

    {:ok, id} = start!(name)
    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:voice_conversation_state, ^id, :listening}
    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)
    store = :sys.get_state(session).store
    assert MapSet.member?(:sys.get_state(session).provider_ids, "provider-session")
    test_pid = self()

    failing_store = %{
      store
      | datasync: fn fd ->
          case File.read!(store.path) |> String.split("\n", trim: true) |> List.last() |> Jason.decode!() do
            %{"type" => "cleanup_enqueued"} ->
              send(test_pid, :cleanup_marker_sync_failed)
              {:error, :eio}

            _record ->
              store.datasync.(fd)
          end
        end
    }

    :sys.replace_state(session, &%{&1 | store: failing_store})
    :ok = VoiceConverse.end_session(name, id)

    assert_receive :cleanup_marker_sync_failed, 1_000
    refute_receive {:voice_conversation, ^id, {:ended, :user_end}}, 100
    refute_receive {:voice_conversation_state, ^id, :ended}, 100
  end

  test "state transitions follow the session state table", %{root: root, name: name} do
    config = config!(root, name)
    start_instance(config)
    {:ok, id} = start!(name)
    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:voice_conversation_state, ^id, :listening}

    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)
    provider = :sys.get_state(session).provider_ref
    :ok = FakeProvider.emit(provider, %Events.UserTranscript{text: "question", final?: true})
    assert_receive {:voice_conversation_state, ^id, :thinking}
    :ok = FakeProvider.emit(provider, %Events.AgentAudio{turn_id: "a", format: :pcm_16000, data_b64: "not-base64"})
    assert_receive {:voice_conversation_state, ^id, :speaking}
    refute :sys.get_state(session).finishing?
    :ok = FakeProvider.emit(provider, %Events.Interruption{turn_id: "a"})
    assert_receive {:voice_conversation_state, ^id, :listening}
    assert_receive {:voice_conversation, ^id, %Events.Usage{boundary: :turn_end}}
  end

  test "an unexpected close closes the old provider and cleans up both provider conversations", %{
    root: root,
    name: name
  } do
    config = config!(root, name)
    start_instance(config)
    {:ok, id} = start!(name, provider: {FakeProvider, [open_observer: self()]})
    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:fake_provider, :open_spec, %{context: initial_context}}
    assert initial_context =~ "### briefing"

    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)
    first_ref = :sys.get_state(session).provider_ref
    :ok = FakeProvider.emit(first_ref, %Events.ProviderConversationId{id: "first-provider"})
    assert_receive {:voice_conversation_state, ^id, :listening}

    :ok = FakeProvider.emit(first_ref, %Events.UserTranscript{text: "keep this context", final?: true})
    assert_receive {:voice_conversation, ^id, %Events.UserTranscript{final?: true}}
    :ok = FakeProvider.emit(first_ref, %Events.Closed{reason: :unexpected})
    assert_receive {:voice_conversation_state, ^id, :reconnecting}
    assert_eventually(fn -> :close in FakeProvider.calls(first_ref) end)

    assert_eventually(fn -> :sys.get_state(session).provider_ref not in [nil, first_ref] end)
    second_ref = :sys.get_state(session).provider_ref
    assert_receive {:fake_provider, :open_spec, %{context: context}}
    assert context =~ "user_turn: keep this context"
    :ok = FakeProvider.emit(second_ref, %Events.ProviderConversationId{id: "second-provider"})
    assert_receive {:voice_conversation_state, ^id, :listening}

    assert :ok = VoiceConverse.end_session(name, id)
    assert_receive {:voice_conversation, ^id, {:ended, :user_end}}, 1_000
    assert_end_and_cleanup(root, id, "user_end", ["first-provider", "second-provider"])
  end

  test "provider expiry ends the session as max duration without reconnecting", %{root: root, name: name} do
    start_instance(config!(root, name))
    {:ok, id} = start!(name, provider: {FakeProvider, [open_observer: self()]})
    assert_receive {:fake_provider, :open_spec, _}
    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)
    ref = :sys.get_state(session).provider_ref

    :ok = FakeProvider.emit(ref, %Events.ProviderConversationId{id: "expires"})
    assert_receive {:voice_conversation_state, ^id, :listening}
    :ok = FakeProvider.emit(ref, %Events.Closed{reason: :provider_session_limit})
    assert_receive {:voice_conversation, ^id, {:ended, :max_duration}}, 1_000
    refute_received {:voice_conversation_state, ^id, :reconnecting}
    refute_received {:fake_provider, :open_spec, _}
  end

  test "a target reported as gone cannot start a session", %{root: root, name: name} do
    config = config!(root, name)
    start_instance(config)

    assert {:error, :target_gone} = VoiceConverse.start_session(name, %{id: "gone", alive: false}, [])
  end

  test "transport grace and terminate persist transport_lost without restarting", %{root: root, name: name} do
    config = config!(root, name, limits: %{max_sessions: 2})
    start_instance(config)

    client =
      spawn(fn ->
        receive do
          :stop -> :ok
        end
      end)

    {:ok, id} = start!(name, client: client)
    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)
    assert_eventually(fn -> :sys.get_state(session).provider_ref != nil end)
    Process.exit(client, :kill)
    assert_eventually(fn -> :sys.get_state(session).transport_token != nil end)
    monitor = Process.monitor(session)
    send(session, {:transport_grace, :sys.get_state(session).transport_token})
    # No client is left to receive {:ended, _}; exit is the barrier that cleanup_enqueued follows session_ended.
    assert_receive {:DOWN, ^monitor, :process, ^session, :normal}, 1_000
    assert_end_and_cleanup(root, id, "transport_lost")
    assert_eventually(fn -> VoiceConverse.SessionRegistry.lookup(name, id) == :error end)

    {:ok, terminate_id} = start!(name)
    assert_receive {:voice_conversation_state, ^terminate_id, :connecting}
    assert_receive {:voice_conversation_state, ^terminate_id, :listening}
    {:ok, terminate_session} = VoiceConverse.SessionRegistry.lookup(name, terminate_id)
    :ok = GenServer.stop(terminate_session, :boom)
    assert_end_and_cleanup(root, terminate_id, "transport_lost")
  end

  test "a provider quota error ends with provider_quota", %{root: root, name: name} do
    config = config!(root, name)
    start_instance(config)
    {:ok, id} = start!(name)
    assert_receive {:voice_conversation_state, ^id, :connecting}
    assert_receive {:voice_conversation_state, ^id, :listening}

    {:ok, session} = VoiceConverse.SessionRegistry.lookup(name, id)
    :ok = FakeProvider.emit(:sys.get_state(session).provider_ref, Events.Error.new(:provider_quota, "quota"))

    assert_receive {:voice_conversation, ^id, {:ended, :provider_quota}}, 1_000
    assert {:ok, records, _meta} = TranscriptStore.read(root, id)
    assert Enum.any?(records, &(&1["type"] == "session_ended" and &1["reason"] == "provider_quota"))
  end

  defp start!(name, opts \\ []) do
    target = Keyword.get(opts, :target, %{id: "target"})

    VoiceConverse.start_session(
      name,
      target,
      Keyword.merge(
        [client: self(), provider: {FakeProvider, [script: [%Events.ProviderConversationId{id: "provider-session"}]]}],
        Keyword.delete(opts, :target)
      )
    )
  end

  defp start_instance(config), do: start_supervised!(VoiceConverse.child_spec(config))

  defp assert_end_and_cleanup(root, id, reason, provider_ids \\ ["provider-session"]) do
    assert_eventually(fn ->
      case TranscriptStore.read(root, id) do
        {:ok, records, _meta} -> Enum.any?(records, &(&1["type"] == "session_ended" and &1["reason"] == reason))
        _ -> false
      end
    end)

    assert {:ok, records, _meta} = TranscriptStore.read(root, id)
    assert Enum.count(records, &(&1["type"] == "session_ended" and &1["reason"] == reason)) == 1

    assert Enum.sort(for record <- records, record["type"] == "cleanup_enqueued", do: record["provider_id"]) ==
             Enum.sort(provider_ids)
  end

  defp assert_eventually(fun, attempts \\ 20) do
    cond do
      fun.() ->
        :ok

      attempts == 0 ->
        flunk("condition did not become true")

      true ->
        Process.sleep(25)
        assert_eventually(fun, attempts - 1)
    end
  end

  defp advancing_clock(started_at, later) do
    {:ok, clock} = Agent.start_link(fn -> 0 end)

    fn ->
      Agent.get_and_update(clock, fn
        0 -> {started_at, 1}
        count -> {later, count + 1}
      end)
    end
  end

  defp config!(root, name, overrides \\ []) do
    {:ok, config} =
      Config.new(
        [
          name: name,
          transcript_root: root,
          credentials: StaticCredentials,
          briefing_source: FakeBriefingSource,
          provider: {FakeProvider, []},
          llm: "test-model",
          cloud_disclosure_accepted: true
        ]
        |> Keyword.merge(overrides)
      )

    config
  end
end
