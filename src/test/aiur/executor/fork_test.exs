unless Code.ensure_loaded?(VoiceConverse.AgentForkStubs) do
  Code.require_file("../../../../packages/elixir/voice_converse/test/support/agent_fork_stubs.ex", __DIR__)
end

defmodule Aiur.Executor.ForkTest do
  use Aiur.TestSupport

  alias Aiur.Executor.{Claims, Fork, HarnessSession}
  alias VoiceConverse.AgentForkStubs, as: Stubs

  @credentials ~w(GITHUB_TOKEN GH_TOKEN AIUR_CLIENT_TOKEN AIUR_ERLANG_COOKIE RELEASE_COOKIE AIUR_SUPERVISOR_TOKEN)

  setup do
    root = Aiur.TestSupport.tmp_root!("executor-fork")
    %{root: root, opts: [path: Path.join(root, "claims.json")]}
  end

  test "Claude uses a closed, read-only JSON invocation in the owner's profile", %{root: root, opts: opts} do
    parent = Stubs.claude_parent(root)
    register_claude(parent, opts)
    exe = Stubs.claude_stub(root, parent, :answer)

    env = Map.new(@credentials, &{&1, "fixture-credential"}) |> Map.put("CLAUDE_CONFIG_DIR", "/different/profile")

    Stubs.with_env(env, fn ->
      assert {:ok, %{answer: "It hid the real error.", fork_id: "child-session-1", usage: %{origin: :fork}}} =
               Fork.query("Why?", opts ++ [claude_executable: exe, max_turns: 2])
    end)

    id = Stubs.parent_id()
    argv = Stubs.recorded(root, "argv")
    assert ["-p", "--resume", ^id, "--fork-session" | _] = argv
    assert "--no-session-persistence" in argv
    assert "--strict-mcp-config" in argv
    pairs = Enum.chunk_every(argv, 2, 1, :discard)
    assert ["--tools", "Read,Grep,Glob"] in pairs
    assert ["--permission-mode", "plan"] in pairs
    assert ["--max-turns", "2"] in pairs
    assert ["--output-format", "json"] in pairs
    assert List.last(Stubs.recorded(root, "stdin")) == "Question: Why?"
    assert Stubs.recorded(root, "cwd") == [parent.repo]

    env = Stubs.recorded(root, "env")
    assert "CLAUDE_CONFIG_DIR=#{parent.config_dir}" in env
    assert Enum.all?(@credentials, fn name -> Enum.all?(env, &(not String.starts_with?(&1, name <> "="))) end)
  end

  test "Claude leaves the parent transcript, project directory and worktree unchanged", %{root: root, opts: opts} do
    parent = Stubs.claude_parent(root)
    register_claude(parent, opts)
    exe = Stubs.claude_stub(root, parent, :answer)
    before = Stubs.parent_state(parent.transcript, parent.project_dir, parent.repo)

    assert {:ok, %{fork_id: "child-session-1"}} = Fork.query("Why?", opts ++ [claude_executable: exe])
    assert Stubs.parent_state(parent.transcript, parent.project_dir, parent.repo) == before
  end

  test "Codex uses the recorded profile and forks an ephemeral read-only thread", %{root: root, opts: opts} do
    parent = Stubs.codex_parent(root)
    register(%{"CODEX_THREAD_ID" => Stubs.parent_id(), "CODEX_HOME" => parent.codex_home, "PWD" => parent.repo}, opts)
    exe = Stubs.codex_stub(root, parent, "fork-thread")
    before = Stubs.parent_state(parent.rollout, parent.sessions_dir, parent.repo)

    Stubs.with_env(%{"CODEX_HOME" => "/different/profile"}, fn ->
      assert {:ok, %{answer: "It covers the retry.", fork_id: "fork-thread"}} = Fork.query("Why?", opts ++ [codex_executable: exe])
    end)

    assert "CODEX_HOME=#{parent.codex_home}" in Stubs.recorded(root, "env")
    frames = root |> Stubs.recorded("rpc") |> Enum.map(&Jason.decode!/1) |> Map.new(&{&1["method"], &1["params"]})
    assert %{"threadId" => id, "sandbox" => "read-only", "approvalPolicy" => "never", "ephemeral" => true} = frames["thread/fork"]
    assert id == Stubs.parent_id()
    assert %{"threadId" => "fork-thread", "approvalPolicy" => "never", "sandboxPolicy" => %{"type" => "readOnly", "networkAccess" => false}} = frames["turn/start"]
    assert Stubs.parent_state(parent.rollout, parent.sessions_dir, parent.repo) == before
  end

  test "an owner without a usable handle returns Executor fork unavailable", %{root: root, opts: opts} do
    parent = Stubs.claude_parent(root)
    opts = opts ++ [claude_executable: Stubs.claude_stub(root, parent, :answer)]
    assert {:error, :executor_fork_unavailable} = Fork.query("Why?", opts)
    assert {:ok, _} = Claims.claim("executor", opts)
    assert {:error, :executor_fork_unavailable} = Fork.query("Why?", opts)
    register(%{"CLAUDE_CODE_SESSION_ID" => Stubs.parent_id(), "CLAUDE_PID" => "2147483646", "PWD" => parent.repo}, opts)
    assert {:error, :executor_fork_unavailable} = Fork.query("Why?", opts)
    refute File.exists?(Path.join(root, "argv"))
  end

  test "changing the owner's session does not permit a second fork and timeout kills the process group", %{root: root, opts: opts} do
    parent = Stubs.claude_parent(root)
    register_claude(parent, opts)
    exe = Stubs.claude_stub(root, parent, :hang)
    opts = opts ++ [claude_executable: exe, timeout_ms: 2_000]
    fork = Task.async(fn -> Fork.query("Why?", opts) end)

    pid = Stubs.recorded_pid(root, "pid")
    child = Stubs.recorded_pid(root, "grandchild")
    register(%{"CLAUDE_CODE_SESSION_ID" => "00000000-0000-4000-8000-000000000000", "PWD" => parent.repo}, opts)
    assert {:error, :fork_busy} = Fork.query("And then?", opts)
    assert {:error, :executor_fork_unavailable} = Task.await(fork, 4_000)
    assert Stubs.gone?(pid)
    assert Stubs.gone?(child)
  end

  defp register_claude(parent, opts) do
    register(%{"CLAUDE_CODE_SESSION_ID" => Stubs.parent_id(), "CLAUDE_CONFIG_DIR" => parent.config_dir, "PWD" => parent.repo}, opts)
  end

  defp register(env, opts) do
    assert {:ok, _} = Claims.claim("executor", [session: HarnessSession.detect(env)] ++ opts)
  end
end
