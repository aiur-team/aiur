defmodule VoiceConverse.Provider.OpenAILiveTest do
  use ExUnit.Case, async: true

  import ExUnit.CaptureLog
  import VoiceConverse.Testing.OpenAIFixture
  alias VoiceConverse.Events
  alias VoiceConverse.Provider.OpenAILive, as: Provider
  require VoiceConverse.Testing.ProviderConformance
  VoiceConverse.Testing.ProviderConformance.conformance(Provider)

  @sentinel "openai-sentinel-key"
  @timeout 2_000

  test "conformance: starts with documented settings, streams requested PCM and ends after silence" do
    {:ok, pid} = Provider.open(spec())
    assert_receive :credential_probe, @timeout
    assert_receive :credential_connect, @timeout
    assert_receive {:socket, "wss://api.openai.com/v1/live/sessions", [{"Authorization", "Bearer " <> @sentinel}]}

    assert_receive {:wire, %{"type" => "session.start", "session" => session}}, @timeout
    assert session["model"] == "gpt-live-1"
    assert session["store"] == false
    assert session["audio"]["format"] == %{"type" => "audio/pcm", "rate" => 24_000}
    assert [%{"role" => "developer", "content" => [%{"type" => "input_text"}]}] = session["input"]
    assert %{"type" => "responses", "responses" => response} = session["delegation"]
    assert response["model"] == "gpt-6-luna"
    assert [%{"type" => "function", "name" => "get_status", "parameters" => %{"type" => "object"}}] = response["tools"]

    microphone = <<0::little-signed-16, 300::little-signed-16, 600::little-signed-16>>
    Provider.push_audio(pid, Base.encode64(microphone))
    :sys.get_state(pid)
    refute_received {:wire, _}

    frame(pid, %{type: "session.started", session: %{id: "live_123", status: "active"}})
    assert_receive {:voice_conversation, ^pid, %Events.ProviderConversationId{id: "live_123"}}, @timeout
    assert_receive {:wire, %{"type" => "session.input_audio.append", "audio" => input}}, @timeout
    assert Base.decode64!(input) == <<0::little-signed-16, 200::little-signed-16, 400::little-signed-16>>

    frame(pid, %{type: "session.output_audio.delta", delta: Base.encode64(microphone)})
    frame(pid, %{type: "session.output_transcript.delta", delta: "Hello", start_ms: 1_000, end_ms: 1_150})

    assert_receive {:voice_conversation, ^pid, %Events.AgentAudio{turn_id: turn, format: :pcm_44100, data_b64: data}},
                   @timeout

    assert Base.decode64!(data) ==
             <<0::little-signed-16, 163::little-signed-16, 326::little-signed-16, 489::little-signed-16>>

    assert_receive {:voice_conversation, ^pid,
                    %Events.AgentTextTiming{turn_id: ^turn, text: "Hello", estimated: true, chars: [{0, 1} | _]}},
                   @timeout

    assert_receive {:voice_conversation, ^pid, %Events.AgentText{turn_id: ^turn, text: "Hello", final?: true}}, @timeout
    refute Events.Interruption in Provider.capabilities().events
    refute Provider.capabilities().manual_truncation
    refute_received {:voice_conversation, ^pid, %Events.Interruption{}}

    Provider.close(pid)
    assert_receive {:wire, %{"type" => "session.close"}}, @timeout
    frame(pid, %{type: "session.closed", reason: "close_requested"})
    assert_receive :closed, @timeout
  end

  test "conformance: delegated function calls round-trip once; commentary and thinking use separate commands" do
    pid = start()

    call = %{
      type: "response.event",
      delegation_id: "del_123",
      event: %{
        type: "response.output_item.done",
        item: %{type: "function_call", status: "completed", call_id: "call_123", name: "get_status", arguments: "{}"}
      }
    }

    frame(pid, call)
    frame(pid, call)

    assert_receive {:voice_conversation, ^pid, %Events.ToolCall{call_id: "call_123", name: "get_status", params: %{}}},
                   @timeout

    Provider.tool_result(pid, "call_123", %{text: "Active", is_error: false})
    assert_receive {:wire, %{"type" => "response.item.create", "item" => item}}, @timeout
    assert %{"type" => "function_call_output", "call_id" => "call_123", "output" => output} = item
    assert Jason.decode!(output) == %{"text" => "Active", "is_error" => false}
    assert_receive {:wire, %{"type" => "response.create"}}, @timeout
    refute_received {:voice_conversation, ^pid, %Events.ToolCall{}}

    Provider.send_context(pid, "Run is active.")
    Provider.announce(pid, "The run is ready. " <> String.duplicate("é", 300), when: :idle)

    assert_receive {:wire,
                    %{"type" => "session.thinking.append", "content" => "Run is active.", "delegation_id" => nil}},
                   @timeout

    assert_receive {:wire,
                    %{"type" => "session.commentary.append", "content" => "The run is ready.", "delegation_id" => nil}},
                   @timeout

    frame(pid, %{type: "session.closed", reason: "expired"})
    assert_receive {:voice_conversation, ^pid, %Events.Closed{reason: :provider_session_limit}}, @timeout
    assert_receive :closed, @timeout
  end

  test "key is fetched at connect and omitted from state, logs, and failure events" do
    log =
      capture_log(fn ->
        pid = start()
        monitor = Process.monitor(pid)
        assert_no_secret(pid, @sentinel)
        frame(pid, %{type: "error", error: %{code: "invalid_api_key", message: @sentinel}})
        assert_receive {:voice_conversation, ^pid, %Events.Error{code: :provider_auth} = error}, @timeout
        assert_receive {:voice_conversation, ^pid, %Events.Closed{reason: :provider_auth}}, @timeout
        assert_receive {:DOWN, ^monitor, :process, ^pid, :normal}, @timeout
        refute inspect(error) =~ @sentinel
      end)

    refute log =~ @sentinel
  end

  defp start do
    {:ok, pid} = Provider.open(spec())
    assert_receive :credential_connect, @timeout
    assert_receive {:wire, %{"type" => "session.start"}}, @timeout
    frame(pid, %{type: "session.started", session: %{id: "live_fixture"}})
    assert_receive {:voice_conversation, ^pid, %Events.ProviderConversationId{id: "live_fixture"}}, @timeout
    pid
  end
end
