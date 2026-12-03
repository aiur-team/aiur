defmodule VoiceClientLocalHostIntegrationTest do
  use ExUnit.Case, async: false

  alias VoiceConverse.{Events, TranscriptStore}
  alias VoiceConverse.Testing.FakeProvider

  setup do
    nonce = Base.encode16(:crypto.strong_rand_bytes(8))
    root = Path.join(System.tmp_dir!(), "voice-client-host-#{nonce}")
    File.mkdir_p!(root)
    File.write!(Path.join(root, "briefing.md"), "# Summary\nBuilding a telescope\n")
    File.write!(Path.join(root, "notes.md"), "Lens specifications")

    previous = Application.get_all_env(:local_host)
    Application.put_env(:local_host, :root, root)
    Application.put_env(:local_host, :port, 0)
    Application.put_env(:local_host, :provider, "fake")
    Application.put_env(:local_host, :llm, "fake")

    on_exit(fn ->
      Enum.each(previous, fn {key, value} -> Application.put_env(:local_host, key, value) end)
      :persistent_term.erase({VoiceConverse.TokenIssuer.Hmac, :secret, LocalHost.Voice})
      VoiceConverse.TestCleanup.rm_rf!(root)
    end)

    start_supervised!({LocalHost.Files, interval: 60_000})
    %{root: root}
  end

  test "the TypeScript client completes a real standalone-host session", %{root: root} do
    {:ok, config} = LocalHost.voice_config()

    config = %{
      config
      | provider:
          {FakeProvider,
           [open_observer: self(), script: [%Events.ProviderConversationId{id: "client-test"}]]}
    }

    start_supervised!(VoiceConverse.child_spec(config))

    :ok =
      VoiceConverse.TokenIssuer.Hmac.put_secret(LocalHost.Voice, :crypto.strong_rand_bytes(32))

    listener = start_supervised!({Bandit, plug: LocalHost.Router, ip: {127, 0, 0, 1}, port: 0})
    {:ok, {{127, 0, 0, 1}, port}} = ThousandIsland.listener_info(listener)
    Application.put_env(:local_host, :port, port)

    node =
      System.find_executable("node") || flunk("Node.js is required for the client integration")

    client_script = Path.join(__DIR__, "local_host_client.mjs")

    client =
      Port.open(
        {:spawn_executable, node},
        [
          :binary,
          :exit_status,
          {:line, 8192},
          args: [client_script, "http://127.0.0.1:#{port}"]
        ]
      )

    on_exit(fn -> if Port.info(client), do: Port.close(client) end)

    assert_receive {:fake_provider, :open_spec, spec}, 5_000
    assert spec.context =~ "Building a telescope"
    assert_receive {^client, {:data, {:eol, "LISTENING"}}}, 5_000

    state = :sys.get_state(spec.owner)
    id = state.id

    assert :ok =
             FakeProvider.emit(state.provider_ref, %Events.AgentText{
               turn_id: "client-test",
               text: "Building a telescope",
               final?: true
             })

    assert_receive {^client, {:data, {:eol, "TEXT Building a telescope"}}}, 5_000

    assert :ok =
             FakeProvider.emit(state.provider_ref, %Events.ToolCall{
               call_id: "client-draft",
               name: "propose_instruction",
               params: %{"text" => "Polish the lens"}
             })

    assert_receive {^client, {:data, {:eol, "DRAFT " <> draft_id}}}, 5_000
    refute File.exists?(Path.join(root, "outbox.ndjson"))
    assert true = Port.command(client, "confirm #{draft_id}\n")
    assert_receive {^client, {:data, {:eol, "DELIVERY confirmed"}}}, 5_000

    records =
      root
      |> Path.join("outbox.ndjson")
      |> File.read!()
      |> String.split("\n", trim: true)
      |> Enum.map(&Jason.decode!/1)

    assert [%{"type" => "instruct", "ref" => ^draft_id, "text" => "Polish the lens"}] = records
    assert true = Port.command(client, "end\n")
    assert_receive {^client, {:data, {:eol, "ENDED"}}}, 5_000
    assert {:ok, transcript, _meta} = TranscriptStore.read(Path.join(root, "transcripts"), id)
    assert Enum.any?(transcript, &(&1["type"] == "session_ended"))
  end
end
