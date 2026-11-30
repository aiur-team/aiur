defmodule AiurWeb.AgentConversationsTest do
  # A host app (Open Game Maker's editor and bug-report chats) starts a real
  # worker conversation with no ticket of its own; the Executor must hear about
  # it at once, and a retried start must not file a second ticket.
  use ExUnit.Case, async: true

  alias AiurWeb.AgentConversations

  setup %{test: name} do
    test = self()

    dir = Aiur.TestSupport.tmp_root!(Atom.to_string(name))
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)

    opts = [
      receipt_dir: {:ok, dir},
      label_prefix: "agent",
      repository: fn -> {:ok, {"owner", "repo"}} end,
      find_issue: fn marker, _opts ->
        send(test, {:find, marker})
        {:ok, Process.get(:existing)}
      end,
      create_issue: fn attrs, _opts ->
        send(test, {:create, attrs})
        {:ok, %{"number" => 1405, "url" => "https://github.com/o/r/issues/1405"}}
      end,
      notify: fn kind, text, notify_opts ->
        send(test, {:notify, kind, text, notify_opts})
        {:ok, 1}
      end,
      publish: fn topic, payload, _opts ->
        send(test, {:publish, topic, payload})
        {:ok, 2, 1}
      end,
      refresh: fn ->
        send(test, :refresh)
        %{refreshed: true}
      end
    ]

    {:ok, opts: opts}
  end

  test "files a conversation ticket that dispatches, and wakes the Executor at once", %{opts: opts} do
    params = %{
      "text" => "The jump arc clips on slopes",
      "owner" => "kevin",
      "path" => "games/blobs",
      "skills" => ["debugging"],
      "logs" => "trace",
      "images" => [%{"url" => "https://github.com/user-attachments/assets/screenshot.png", "alt_text" => "Slope collision"}],
      "complexity" => 2,
      "client_request_id" => "chat-1"
    }

    assert {:ok, started} = AgentConversations.start(params, opts)

    assert started == %{
             conversation_id: "chat-1",
             ticket: "1405",
             url: "https://github.com/o/r/issues/1405",
             created: true,
             thread: "/api/v1/1405/thread",
             messages: "/api/v1/1405/messages"
           }

    assert_received {:create, %{title: "Conversation: The jump arc clips on slopes", labels: ["agent:todo", "agent:conversation", "complexity:2"], body: body}}
    assert body =~ "<!-- aiur:agent-conversation:owner/repo:chat-1 -->"
    assert body =~ "`games/blobs`" and body =~ "Skills: debugging" and body =~ "started by `kevin`" and body =~ "```text\ntrace\n```"
    assert body =~ "![Slope collision](<https://github.com/user-attachments/assets/screenshot.png>)"

    assert_received {:publish, "executor.agent_conversation.started", %{ticket: "1405", owner: "kevin", path: "games/blobs"}}
    assert_received {:notify, "info", "Agent conversation #1405 started by kevin: " <> _, [ticket: "1405", url: "https://github.com/o/r/issues/1405"]}
    assert_received :refresh
  end

  test "a retried start returns the first ticket without filing a second ticket", %{opts: opts} do
    Process.put(:existing, %{"number" => 1405, "url" => "https://github.com/o/r/issues/1405"})

    assert {:ok, %{ticket: "1405", created: false}} = AgentConversations.start(%{"text" => "again", "owner" => "kevin", "client_request_id" => "chat-1"}, opts)
    assert_received {:find, "<!-- aiur:agent-conversation:owner/repo:chat-1 -->"}
    refute_received {:create, _}
    assert_received {:publish, "executor.agent_conversation.started", _}
    assert_received {:notify, "info", _, _}
  end

  test "a recorded request id returns the same ticket even when lookup is unavailable", %{opts: opts} do
    request = %{"text" => "first", "owner" => "kevin", "client_request_id" => "persisted"}
    assert {:ok, %{ticket: "1405", created: true}} = AgentConversations.start(request, opts)
    assert_received {:create, _}
    opts = Keyword.put(opts, :find_issue, fn _, _ -> {:error, :unavailable} end)

    assert {:ok, %{ticket: "1405", created: false}} = AgentConversations.start(request, opts)
    refute_received {:create, _}
  end

  test "refuses requests that would file a bad ticket", %{opts: opts} do
    assert {:error, :blank_text} = AgentConversations.start(%{"text" => " ", "owner" => "kevin"}, opts)
    assert {:error, :invalid_owner} = AgentConversations.start(%{"text" => "x", "owner" => "kevin weaver"}, opts)
    assert {:error, :invalid_path} = AgentConversations.start(%{"text" => "x", "owner" => "kevin", "path" => "../secrets"}, opts)
    assert {:error, :invalid_path} = AgentConversations.start(%{"text" => "x", "owner" => "kevin", "path" => "/etc"}, opts)
    assert {:error, :invalid_skills} = AgentConversations.start(%{"text" => "x", "owner" => "kevin", "skills" => ["Bad Skill"]}, opts)
    assert {:error, :invalid_complexity} = AgentConversations.start(%{"text" => "x", "owner" => "kevin", "complexity" => 9}, opts)
    assert {:error, :invalid_images} = AgentConversations.start(%{"text" => "x", "owner" => "kevin", "images" => [%{"url" => "http://example.com/image.png"}]}, opts)
    refute_received {:create, _}
  end

  test "a tracker failure files nothing and announces nothing", %{opts: opts} do
    opts = Keyword.put(opts, :create_issue, fn _attrs, _opts -> {:error, :rate_limited} end)

    assert {:error, {:tracker, :rate_limited}} = AgentConversations.start(%{"text" => "x", "owner" => "kevin"}, opts)
    refute_received {:publish, _, _}
    refute_received {:notify, _, _, _}
  end

  test "a missing configured repository is rejected before filing" do
    assert {:error, :repository_unavailable} =
             AgentConversations.start(%{"text" => "x", "owner" => "kevin"},
               repository: fn -> {:error, :missing_configured_repository} end,
               find_issue: fn _, _ -> {:ok, nil} end
             )
  end

  test "a failed Executor notification makes the start fail visibly and can be retried", %{opts: opts} do
    opts = Keyword.put(opts, :notify, fn _kind, _text, _notify_opts -> {:error, :publisher_down} end)

    assert {:error, {:announcement, :operator_notify, {:error, :publisher_down}}} =
             AgentConversations.start(%{"text" => "x", "owner" => "kevin", "client_request_id" => "retry"}, opts)
  end

  test "a failed durable wake makes the start fail visibly", %{opts: opts} do
    opts = Keyword.put(opts, :publish, fn _topic, _payload, _publish_opts -> {:error, :journal_down} end)

    assert {:error, {:announcement, :executor_wake, {:error, :journal_down}}} =
             AgentConversations.start(%{"text" => "x", "owner" => "kevin", "client_request_id" => "wake-failure"}, opts)
  end
end
