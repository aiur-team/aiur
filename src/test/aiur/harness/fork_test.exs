Code.require_file("../../../../packages/elixir/voice_converse/test/support/agent_fork_stubs.ex", __DIR__)

defmodule Aiur.Harness.ForkTest do
  use Aiur.TestSupport

  alias Aiur.{Harness, TrackerIdentity}
  alias Aiur.OpenAICompat.Session
  alias Aiur.VoiceConverse.Host.{Conversation, Worker}
  alias VoiceConverse.AgentForkStubs, as: Stubs

  defmodule History do
    def list_entries(_ref, opts) do
      entries = for index <- 1..41, do: %{role: :assistant, body: "entry-#{index}-end"}
      entries = entries ++ [%{role: :assistant, body: "Authorization: Bearer secret-with-long-value"}]
      {:ok, %{entries: Enum.take(entries, -opts[:limit]), complete_from_start: false, prev_cursor: "older"}}
    end
  end

  setup do
    %{root: Aiur.TestSupport.tmp_root!("harness-fork")}
  end

  test "Claude forks a mid-turn session and leaves its transcript and worktree unchanged", %{root: root} do
    parent = Stubs.claude_parent(root)
    exe = Stubs.claude_stub(root, parent, :answer)
    before = Stubs.parent_state(parent.transcript, parent.project_dir, parent.repo)
    ref = agent(Stubs.claude_handle(parent), "claude-repl", claude_executable: exe)

    assert {:ok, %{answer: "It hid the real error.", fork_id: "child-session-1", usage: usage}} = Harness.fork(ref, "Why?", max_turns: 2)
    assert usage.origin == :fork
    assert [%{id: "request-1", model: "claude-sonnet-4-6", tokens: %{"input_tokens" => 10, "output_tokens" => 5}}] = usage.requests
    refute Map.has_key?(usage, :cost_usd)
    argv = Stubs.recorded(root, "argv")
    assert Enum.chunk_every(argv, 2, 1, :discard) |> Enum.member?(["--resume", Stubs.parent_id()])
    assert "--fork-session" in argv
    assert "plan" in argv
    assert "Read,Grep,Glob" in argv
    assert Stubs.parent_state(parent.transcript, parent.project_dir, parent.repo) == before
  end

  test "Codex sends an ephemeral fork and starts a read-only turn on the fork id", %{root: root} do
    parent = Stubs.codex_parent(root)
    exe = Stubs.codex_stub(root, parent, "fork-thread")
    before = Stubs.parent_state(parent.rollout, parent.sessions_dir, parent.repo)
    ref = agent(Stubs.codex_handle(parent), "codex", codex_executable: exe)

    assert {:ok, %{answer: "It covers the retry.", fork_id: "fork-thread", usage: %{tokens: %{"totalTokens" => 42}}}} = Harness.fork(ref, "Why?")
    frames = root |> Stubs.recorded("rpc") |> Enum.map(&Jason.decode!/1) |> Map.new(&{&1["method"], &1["params"]})
    assert %{"ephemeral" => true, "excludeTurns" => true, "sandbox" => "read-only", "approvalPolicy" => "never", "threadId" => parent_id} = frames["thread/fork"]
    assert parent_id == Stubs.parent_id()
    refute Map.has_key?(frames["thread/fork"], "lastTurnId")
    assert %{"threadId" => "fork-thread", "sandboxPolicy" => %{"type" => "readOnly", "networkAccess" => false}} = frames["turn/start"]
    assert Stubs.parent_state(parent.rollout, parent.sessions_dir, parent.repo) == before
    argv = Stubs.recorded(root, "argv")
    for feature <- ["plugins", "apps"], do: assert(Enum.chunk_every(argv, 2, 1, :discard) |> Enum.member?(["--disable", feature]))
  end

  test "Codex refuses to fork when a workspace has an enabled MCP server", %{root: root} do
    parent = Stubs.codex_parent(root)
    exe = Stubs.codex_stub(root, parent, "fork-thread", %{"mcp_servers" => %{"fixture" => %{"enabled" => true}}})
    ref = agent(Stubs.codex_handle(parent), "codex", codex_executable: exe)

    assert {:error, :unsafe_cli} = Harness.fork(ref, "Why?")
    frames = root |> Stubs.recorded("rpc") |> Enum.map(&Jason.decode!/1)
    assert Enum.map(frames, & &1["method"]) == ["initialize", "initialized", "config/read"]
  end

  test "history copy reads a snapshot and refuses a provider's unsolicited write call", %{root: root} do
    initial_messages = [%{"role" => "user", "content" => "The original context"}]
    owner = self()
    config = config(fn request -> reply_to_history_request(request, owner) end)
    original = %{config: config, messages: initial_messages, workspace: root}
    {:ok, pid} = Session.start_link(original)
    assert Harness.fork_capability("kimi") == :history_copy
    ref = %{id: "history", backend: "kimi", session: %{session_pid: pid}}

    assert {:ok, %{answer: "The copied context explains the change.", usage: %{tokens: %{"prompt_tokens" => 14}, origin: :fork}}} = Harness.fork(ref, "Why?")
    assert_receive {:request, first}, 1_000
    assert Enum.take(first["messages"], 1) == initial_messages
    assert Enum.map(first["tools"], &get_in(&1, ["function", "name"])) == ~w(read_file list_files)
    assert_receive {:request, second}, 1_000
    assert List.last(second["messages"])["content"] == "Tool refused by the read-only fork."
    refute File.exists?(Path.join(root, "must-not-exist"))
    assert Session.get(pid) == original
  end

  test "adapters without callbacks replay only the last 40 redacted entries" do
    {:ok, identity} = TrackerIdentity.from_github(%{"node_id" => "I_42", "number" => 42}, {"org", "repo"}, {"org", "repo"})
    target = %Worker{identity: identity}
    ref = %{id: "replay", backend: "muse", session: %{}}
    assert Harness.fork_capability("muse") == :replay
    owner = self()

    model = fn prompt ->
      send(owner, {:prompt, prompt})
      {:ok, "Answer from replay"}
    end

    context = fn limit -> Conversation.replay(target, history: History, n: limit) end
    assert {:ok, %{answer: "Answer from replay"}} = Harness.fork(ref, "Why?", replay_model: model, replay_context: context, briefing: "The briefing")
    assert_receive {:prompt, prompt}, 1_000
    assert prompt =~ "The briefing"
    assert prompt =~ "entry-3-end"
    assert prompt =~ "entry-41-end"
    refute prompt =~ "entry-2-end"
    refute prompt =~ "secret-with-long-value"
  end

  test "a concurrent fork of the same agent is refused and the timed-out process group is killed", %{root: root} do
    parent = Stubs.claude_parent(root)
    exe = Stubs.claude_stub(root, parent, :hang)
    ref = agent(Stubs.claude_handle(parent), "claude-repl", claude_executable: exe)
    fork = Task.async(fn -> Harness.fork(ref, "Why?", timeout_ms: 2_000) end)

    child = Stubs.recorded_pid(root, "grandchild")
    replacement = %{ref | session: %{ref.session | thread_id: "00000000-0000-4000-8000-000000000000"}}
    assert {:error, :fork_busy} = Harness.fork(replacement, "Another question", timeout_ms: 200)
    assert {:error, :timeout} = Task.await(fork, 4_000)
    assert Stubs.gone?(child)
  end

  test "the native deadline also kills the CLI compatibility probe", %{root: root} do
    parent = Stubs.claude_parent(root)
    exe = Stubs.write_exe(Path.join(root, "claude"), "#!/bin/sh\nsleep 300 &\necho $! > '#{root}/grandchild'\nwait\n")
    ref = agent(Stubs.claude_handle(parent), "claude-repl", claude_executable: exe)

    assert {:error, :timeout} = Harness.fork(ref, "Why?", timeout_ms: 1_000)
    assert Stubs.gone?(Stubs.recorded_pid(root, "grandchild"))
  end

  defp agent(handle, backend, opts) do
    %{id: "worker", backend: backend, session: %{thread_id: handle.session_id, workspace: handle.cwd, fork_config_dir: handle.config_dir, fork_options: opts}}
  end

  defp config(request_fun) do
    %{transport: :chat_completions, base_url: "https://example.test", api_key: "fixture", model: "test-model", quirks: %{}, request_fun: request_fun}
  end

  defp reply_to_history_request(%{json: json}, owner) do
    send(owner, {:request, json})

    if List.last(json["messages"])["role"] == "tool" do
      complete(%{"role" => "assistant", "content" => "The copied context explains the change."})
    else
      args = Jason.encode!(%{"path" => "must-not-exist", "content" => "modified"})
      complete(%{"role" => "assistant", "tool_calls" => [%{"id" => "write", "type" => "function", "function" => %{"name" => "write_file", "arguments" => args}}]})
    end
  end

  defp complete(message) do
    {:ok, %{status: 200, body: %{"choices" => [%{"message" => message, "finish_reason" => "stop"}], "usage" => %{"prompt_tokens" => 7}}}}
  end
end
