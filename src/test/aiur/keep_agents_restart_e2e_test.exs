defmodule Aiur.KeepAgentsRestartE2ETest do
  use ExUnit.Case, async: false
  import Aiur.TestSupport.EngineCase
  import Aiur.TestSupport, only: [receive_barrier: 1]
  alias Aiur.TestCleanup
  alias Aiur.TestSupport.WorkflowFiles

  @moduletag :integration
  @tag timeout: 180_000
  setup_all do
    # An interrupted prior run may leave test-owned tmux servers behind.
    # Sweep only stale entries in the exact namespace this module creates.
    sweep_stale_tmux_sockets("keep-agents-test-")

    :ok
  end

  test "startup sweep removes stale sockets without stopping live servers" do
    prefix = "keep-agents-test-#{Base.encode16(:crypto.strong_rand_bytes(6), case: :lower)}"
    live_socket = prefix <> "-live"
    stale_socket = prefix <> "-stale"
    stale_path = Path.join(tmux_socket_dir(), stale_socket)
    ensure_tmux_socket_dir!()
    File.write!(stale_path, "stale socket path fixture")

    on_exit(fn -> cleanup_tmux_sockets(prefix) end)

    assert {_, 0} = System.cmd("tmux", ["-L", live_socket, "new-session", "-d", "-s", "keep-agents", "sleep 120"])

    sweep_stale_tmux_sockets(prefix)

    assert {_, 0} = System.cmd("tmux", ["-L", live_socket, "has-session"])
    refute File.exists?(stale_path)
  end

  test "startup sweep preserves a live server from another run" do
    foreign_socket = "keep-agents-test-other-#{Base.encode16(:crypto.strong_rand_bytes(6), case: :lower)}"

    on_exit(fn -> cleanup_tmux_sockets(foreign_socket) end)

    assert {_, 0} = System.cmd("tmux", ["-L", foreign_socket, "new-session", "-d", "-s", "keep-agents-foreign", "sleep 120"])

    sweep_stale_tmux_sockets("keep-agents-test-")

    assert {_, 0} = System.cmd("tmux", ["-L", foreign_socket, "has-session"])
  end

  @tag timeout: 180_000
  test "four mid-turn providers survive a staged engine restart and polling admits a fifth" do
    restart_case(:staged)
  end

  @tag timeout: 180_000
  @tag skip: not match?({_, 0}, System.cmd("node", ["--input-type=module", "-e", "import('node:module').then(m => m.stripTypeScriptTypes('const v: number = 1'))"], stderr_to_stdout: true))
  test "keeper verifies a new dispatch while four staged providers keep their sessions" do
    restart_case(:keeper)
  end

  @tag timeout: 180_000
  test "an incompatible schema falls back for every agent and resumes their sessions" do
    restart_case(:incompatible)
  end

  defp restart_case(mode) do
    nonce = Base.encode16(:crypto.strong_rand_bytes(6), case: :lower)
    root = Aiur.TestSupport.tmp_root!("keep-agents-engine-#{nonce}")
    File.mkdir_p!(Path.join(root, "run"))
    # Keep the Unix socket path below the platform's 108-byte limit.
    endpoint = Path.join("/tmp", "k4-#{nonce}")
    {:ok, socket} = :gen_udp.open(0, [:binary, {:ifaddr, {:local, endpoint}}, {:active, true}])
    File.write!(Path.join(root, "endpoint"), endpoint)
    on_exit(fn -> File.rm(endpoint) end)

    File.write!(Path.join(root, "provider.py"), provider_script())
    fixture = Path.expand("../fixtures/keep_agents_restart/daemon.exs", __DIR__)

    WorkflowFiles.write_workflow_file!(Path.join(root, "workflow.yaml"),
      tracker_kind: "memory",
      workspace_root: Path.join(root, "workspaces"),
      tracker_active_states: ["todo", "in-progress"],
      tracker_terminal_states: ["done"],
      poll_interval_seconds: if(mode == :keeper, do: 300, else: 5),
      max_concurrent_agents: 5,
      max_turns: 1,
      codex_command: "python3 #{Path.join(root, "provider.py")} #{root}",
      hook_after_create: ~s(git -C "$PWD" init -q; echo ready > README.md; git -C "$PWD" add README.md; git -C "$PWD" -c user.name=Test -c user.email=test@example.test commit -qm fixture),
      pre_warmed_sessions: 0
    )

    workflow = Path.join(root, "workflow.yaml")
    File.write!(workflow, String.replace(File.read!(workflow), "agent:\n", "agent:\n  max_cpu_pressure: null\n  target_cpu_pressure: null\n"))
    if mode == :keeper, do: File.write!(workflow, "\nrelease: {proof_timeout_seconds: 25}\n", [:append])
    release = Path.join(root, "release")
    File.rename!(fake_release(), release)
    if mode == :keeper, do: File.write!(Path.join(release, "AIUR_BUILD_STAMP"), "source_sha=#{String.duplicate("a", 40)}\n")
    epmd = System.find_executable("epmd") || raise "epmd is required for the real restart fixture"
    epmd_bin = Path.join(release, "erts-0/bin")
    File.mkdir_p!(epmd_bin)
    File.ln_s!(epmd, Path.join(epmd_bin, "epmd"))

    paths = Path.wildcard(Path.join([Mix.Project.build_path(), "lib", "*", "ebin"]))
    elixir = System.find_executable("elixir")
    vm = Enum.map_join(paths, " ", &("-pa " <> quote_shell(Path.expand(&1))))

    boot = """
    #!/usr/bin/env bash
    cookie='' node=''
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --cookie) shift; cookie="$1" ;;
        --name) shift; node="$1" ;;
      esac
      shift
    done
    export KEEP_AGENTS_ROOT=#{quote_shell(root)}
    if [ -f "$KEEP_AGENTS_ROOT/corrupt-handoff" ]; then
      python3 - "$KEEP_AGENTS_ROOT/runtime/handoff/current.json" <<'PYTHON'
    import json
    import pathlib
    import sys

    path = pathlib.Path(sys.argv[1])
    record = json.loads(path.read_text())
    record["handoff_schema"] = 99
    path.write_text(json.dumps(record))
    PYTHON
      rm "$KEEP_AGENTS_ROOT/corrupt-handoff"
    fi
    export ERL_FLAGS='+S 2:2 +SDio 1 +SDcpu 1'
    exec #{quote_shell(elixir)} #{vm} --cookie "$cookie" --name "$node" #{quote_shell(fixture)}
    """

    rpc = """
    #!/usr/bin/env bash
    export ERL_FLAGS='+S 2:2 +SDio 1 +SDcpu 1'
    exec #{quote_shell(elixir)} --cookie "$RELEASE_COOKIE" --name "keep-agents-rpc-$$@127.0.0.1" --rpc-eval "$RELEASE_NODE" "$2"
    """

    for {file, body} <- [{Path.join(release, "releases/0.1.1/elixir"), boot}, {Path.join(release, "bin/aiur"), rpc}] do
      File.write!(file, body)
      File.chmod!(file, 0o755)
    end

    env = [
      {"USER", System.get_env("USER")},
      {"AIUR_COOKIE_FILE", Path.join(root, "cookie")},
      {"XDG_CONFIG_HOME", Path.join(root, "config")},
      {"AIUR_PROJECT_ROOT", nil},
      {"AIUR_PROJECT_ROOT_SOURCE", nil},
      {"AIUR_RELEASE_DIR", release},
      {"AIUR_BG_STATE_DIR", Path.join(root, "bg")},
      {"AIUR_REPO_ROOT", root},
      {"XDG_RUNTIME_DIR", Path.join(root, "run")},
      {"AIUR_INSTANCE_KEY", ""},
      {"AIUR_RELEASE_NODE", "aiur-keepagents-#{nonce}@127.0.0.1"},
      {"AIUR_RESTART_BUILD_CMD", nil},
      {"AIUR_SESSION_PREFIX", "keep-agents-test-#{nonce}"},
      {"AIUR_TMUX_GRACE_TICKS", "600"}
    ]

    stale_socket = Path.join(tmux_socket_dir(), "keep-agents-test-#{nonce}-stale")
    ensure_tmux_socket_dir!()
    File.write!(stale_socket, "stale socket path fixture")

    on_exit(fn ->
      run_engine(["stop"], env)
      cleanup_tmux_sockets("keep-agents-test-#{nonce}")
      refute Enum.any?(tmux_sockets(), &String.starts_with?(&1, "keep-agents-test-#{nonce}"))
      TestCleanup.rm_rf!(root)
    end)

    {boot_output, status} = run_engine(["--bg", "--no-dashboard"], env)
    assert status == 0, boot_output <> diagnostics(root)
    for _ <- 1..4, do: wait_event(socket, "mid_turn")
    before = agents(env)
    assert length(before) == 4

    identities =
      Map.new(before, fn agent ->
        assert {:ok, identity} = Aiur.ProcessIdentity.resolve(String.to_integer(agent["provider_pid"]))
        {agent["provider_pid"], identity}
      end)

    lifecycle_before = dispatch_events(root)
    assert Enum.sort(Enum.map(lifecycle_before, & &1["attributes"]["ticket"])) == ~w(1 2 3 4)
    tracker_before = read(Path.join(root, "tracker.log"))
    # Simulate a schema mismatch after the predecessor writes its handoff.
    {restart_output, status} = launch_replacement(mode, root, env)
    assert status == 0, restart_output <> diagnostics(root)
    report = json_command(["status", "--handoff", "--json"], env)

    if mode == :incompatible do
      verify_fallback(root, env, socket, before, report, restart_output)
    else
      assert File.exists?(Path.join(release, "staged-build"))
      assert restart_output =~ "adopted=4 fallback=0"
      assert report["fallback"] == []
      assert length(report["adopted"]) == 4

      for agent <- before do
        adopted = Enum.find(report["adopted"], &(&1["identifier"] == agent["identifier"]))
        assert adopted["provider_pid_before"] == agent["provider_pid"]
        assert adopted["provider_pid_after"] == agent["provider_pid"]
        assert adopted["session_id_before"] == agent["session_id"]
        assert adopted["session_id_after"] == agent["session_id"]
        assert Aiur.ProcessIdentity.resolve(String.to_integer(agent["provider_pid"])) == {:ok, identities[agent["provider_pid"]]}, diagnostics(root)
      end

      verify_new_dispatch(mode, root, env, socket, before, lifecycle_before, tracker_before, restart_output)
    end
  end

  defp launch_replacement(:incompatible, root, env) do
    File.touch!(Path.join(root, "corrupt-handoff"))
    run_engine(["restart", "--keep-agents", "--no-build", "--no-dashboard"], env)
  end

  defp launch_replacement(:staged, _root, env) do
    builder = ~S(touch "$AIUR_RESTART_STAGE/staged-build")
    env = List.keystore(env, "AIUR_RESTART_BUILD_CMD", 0, {"AIUR_RESTART_BUILD_CMD", builder})
    run_engine(["restart", "--keep-agents", "--no-dashboard"], env)
  end

  defp launch_replacement(:keeper, root, env), do: run_keeper(root, env)

  defp verify_new_dispatch(:keeper, root, _env, socket, _before, lifecycle_before, _tracker_before, restart_output) do
    assert restart_output =~ "confirmed live dispatch"
    assert wait_dispatch(socket, "5")["ticket"] == "5"
    assert Enum.reject(dispatch_events(root), &(&1["attributes"]["ticket"] == "5")) == lifecycle_before
  end

  defp verify_new_dispatch(:staged, root, env, socket, before, lifecycle_before, tracker_before, _restart_output) do
    assert dispatch_events(root) == lifecycle_before
    assert read(Path.join(root, "tracker.log")) == tracker_before
    complete_agents(env, root, socket, before)
    assert_new_periodic_dispatch(env, socket)
  end

  defp run_keeper(root, env) do
    seed = ~S"""
    run_control_rpc '
      issue = %Aiur.Issue{id: "5", identifier: "5", title: "Handoff 5", state: "todo", selected_backend: "codex"}
      :sys.replace_state(Aiur.Orchestrator.server(), &update_in(&1.last_polled_issues, fn issues -> Map.put(issues, "5", issue) end))
      Aiur.ControlCLI.Protocol.exit_marker(0)'
    """

    assert {_, 0} = run_sourced_engine(seed, env)

    repo = Path.join(root, "source")
    File.mkdir!(repo)
    {_, 0} = System.cmd("git", ["-C", repo, "init", "-q"])
    {_, 0} = System.cmd("git", ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "--allow-empty", "-qm", "candidate"])
    {sha, 0} = System.cmd("git", ["-C", repo, "rev-parse", "HEAD"])

    builder = ~S"""
    touch "$AIUR_RESTART_STAGE/staged-build"
    printf 'source_sha=%s\ndirty=no\n' "$TEST_KEEPER_SHA" >"$AIUR_RESTART_STAGE/AIUR_BUILD_STAMP"
    printf 'release_dir=%s\nsource_sha=%s\n' "$AIUR_RESTART_STAGE" "$TEST_KEEPER_SHA" >"$AIUR_RESTART_BUILD_RECEIPT"
    """

    keeper_env = [
      {"AIUR_RESTART_BUILD_CMD", builder},
      {"AIUR_RESTART_BUILD_VERIFIES", "1"},
      {"AIUR_RESTART_REPO_ROOT", repo},
      {"AIUR_AGENT_WORKSPACE", nil},
      {"AIUR_JS_RUNTIME", System.find_executable("node")},
      {"TEST_KEEPER_SHA", String.trim(sha)}
    ]

    run_engine(["release-keeper", "--urgent", "--", "--no-dashboard"], Map.merge(Map.new(env), Map.new(keeper_env)) |> Map.to_list())
  end

  defp assert_new_periodic_dispatch(env, socket) do
    {output, 0} =
      run_sourced_engine(
        """
        run_control_rpc 'added_at = System.system_time(:millisecond); Application.put_env(:aiur, :memory_tracker_issues, [%Aiur.Issue{id: "5", identifier: "5", title: "new ticket", state: "todo", selected_backend: "codex"}]); IO.puts("ADDED:" <> to_string(added_at)); Aiur.ControlCLI.Protocol.exit_marker(0)'
        """,
        env
      )

    [_, added_at] = Regex.run(~r/ADDED:(\d+)/, output)
    assert wait_dispatch(socket, "5")["timestamp_ms"] >= String.to_integer(added_at)
  end

  defp tmux_sockets do
    socket_dir = tmux_socket_dir()
    if File.dir?(socket_dir), do: File.ls!(socket_dir), else: []
  end

  defp tmux_socket_dir do
    {uid, 0} = System.cmd("id", ["-u"])
    tmux_tmpdir = System.get_env("TMUX_TMPDIR") || "/tmp"
    Path.join(tmux_tmpdir, "tmux-#{String.trim(uid)}")
  end

  defp ensure_tmux_socket_dir! do
    socket_dir = tmux_socket_dir()
    File.mkdir_p!(socket_dir)
    File.chmod!(socket_dir, 0o700)
    socket_dir
  end

  defp cleanup_tmux_sockets(prefix) do
    socket_dir = tmux_socket_dir()

    if File.dir?(socket_dir) do
      socket_dir
      |> File.ls!()
      |> Enum.filter(&String.starts_with?(&1, prefix))
      |> Enum.each(fn socket ->
        System.cmd("tmux", ["-L", socket, "kill-server"], stderr_to_stdout: true)
        remove_tmux_socket!(Path.join(socket_dir, socket))
      end)
    end
  end

  defp sweep_stale_tmux_sockets(prefix) do
    socket_dir = tmux_socket_dir()

    if File.dir?(socket_dir) do
      socket_dir
      |> File.ls!()
      |> Enum.filter(&String.starts_with?(&1, prefix))
      |> Enum.each(&remove_if_stale_tmux_socket(socket_dir, &1))
    end
  end

  defp remove_if_stale_tmux_socket(socket_dir, socket) do
    {_, status} = System.cmd("tmux", ["-L", socket, "list-sessions"], stderr_to_stdout: true)
    if status != 0, do: remove_tmux_socket!(Path.join(socket_dir, socket))
  end

  defp remove_tmux_socket!(path) do
    case File.rm(path) do
      :ok -> :ok
      {:error, :enoent} -> :ok
      {:error, reason} -> raise "cannot remove tmux socket #{path}: #{inspect(reason)}"
    end
  end

  defp verify_fallback(root, env, socket, before, report, restart_output) do
    assert restart_output =~ "adopted=0 fallback=4"
    assert report["adopted"] == []
    assert Enum.map(report["fallback"], & &1["reason"]) == List.duplicate(":schema", 4)
    for _ <- 1..4, do: wait_event(socket, "mid_turn")
    after_fallback = agents(env)
    assert length(after_fallback) == 4

    for agent <- before do
      resumed = Enum.find(after_fallback, &(&1["identifier"] == agent["identifier"]))
      refute resumed["provider_pid"] == agent["provider_pid"]
      assert resumed["session_id"] == agent["session_id"]
      requests = root |> Path.join("thread-requests.ndjson") |> File.read!() |> String.split("\n", trim: true) |> Enum.map(&Jason.decode!/1)

      assert Enum.any?(
               requests,
               &(&1["method"] == "thread/resume" and to_string(&1["pid"]) == resumed["provider_pid"] and &1["thread_id"] == String.replace_suffix(agent["session_id"], "-turn-1", ""))
             )

      refute os_pid_alive?(agent["provider_pid"])
    end

    complete_agents(env, root, socket, after_fallback)
  end

  defp dispatch_events(root) do
    root |> Path.join("lifecycle.ndjson") |> File.read!() |> String.split("\n", trim: true) |> Enum.map(&Jason.decode!/1) |> Enum.filter(&(&1["attributes"]["event"] == "dispatch"))
  end

  defp agents(env) do
    # The fixture's provider can signal mid-turn before the Orchestrator has
    # consumed its session-start update. Subscribe before checking the snapshot.
    script = ~S"""
    AIUR_CONTROL_RPC_TIMEOUT_SECONDS=60 run_control_rpc '
      :ok = Aiur.AgentPubSub.subscribe_running()
      await_ready = fn again ->
        %{running: running} = snapshot = Aiur.Orchestrator.live_snapshot(Aiur.Orchestrator.server(), 15_000)
        if length(running) == 4 and Enum.all?(running, &(is_binary(&1.session_id) and &1.provider_pid != nil)) do
          Aiur.Handoff.CLI.agents(snapshot: snapshot)
        else
          receive do
            {:running_changed, _} -> again.(again)
          end
        end
      end
      await_ready.(await_ready)
    '
    """

    json_response(run_sourced_engine(script, env))["running"]
  end

  defp json_command(args, env), do: json_response(run_engine(args, env))

  defp json_response({output, status}) do
    assert status == 0, output
    output |> String.split("\n") |> Enum.find(&String.starts_with?(&1, "{")) |> Jason.decode!()
  end

  defp wait_event(socket, kind) do
    receive_barrier({:udp, ^socket, _address, _port, data})
    event = Jason.decode!(data)
    if event["event"] == kind, do: event, else: wait_event(socket, kind)
  end

  defp wait_dispatch(socket, ticket) do
    event = wait_event(socket, "dispatch")
    if event["ticket"] == ticket, do: event, else: wait_dispatch(socket, ticket)
  end

  defp complete_agents(env, root, socket, agents) do
    task =
      Task.async(fn ->
        run_sourced_engine(
          """
          AIUR_CONTROL_RPC_TIMEOUT_SECONDS=60 run_control_rpc '
            refs = for {_id, entry} <- :sys.get_state(Aiur.Orchestrator).running, do: Process.monitor(entry.pid)
            {:ok, socket} = :gen_udp.open(0, [:binary, {:ifaddr, {:local, <<>>}}])
            endpoint = File.read!(Path.join(System.fetch_env!("KEEP_AGENTS_ROOT"), "endpoint"))
            :ok = :gen_udp.send(socket, {:local, endpoint}, 0, Jason.encode!(%{event: "monitoring"}))
            :gen_udp.close(socket)
            for ref <- refs do
              receive do
                {:DOWN, ^ref, :process, _, :normal} -> :ok
                {:DOWN, ^ref, :process, _, reason} -> raise "runner failed: \#{inspect(reason)}"
              end
            end
            Aiur.ControlCLI.Protocol.exit_marker(0)'
          """,
          env
        )
      end)

    wait_event(socket, "monitoring")
    for agent <- agents, do: File.write!(Path.join(root, "complete-#{agent["provider_pid"]}"), "complete")
    {output, status} = Task.await(task, :infinity)
    assert status == 0, output

    for agent <- agents do
      assert read(Path.join([root, "workspaces", agent["identifier"], "logs", "agent.ndjson"])) =~ "turn_completed"
    end
  end

  defp read(file) do
    case File.read(file) do
      {:ok, body} -> body
      _ -> ""
    end
  end

  defp diagnostics(root), do: "\n" <> read(Path.join(root, "daemon.log"))
  defp quote_shell(text), do: "'" <> String.replace(text, "'", "'\\''") <> "'"

  defp provider_script do
    ~S"""
    import json
    import os
    import pathlib
    import sys
    import threading
    import socket

    root = pathlib.Path(sys.argv[1])
    thread = 'thread-' + str(os.getpid())
    complete_fifo = root / ('complete-' + str(os.getpid()))
    os.mkfifo(complete_fifo)
    endpoint = (root / 'endpoint').read_text()
    events = socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM)

    def emit(frame):
        print(json.dumps(frame), flush=True)

    def complete():
        with complete_fifo.open() as release:
            release.read()
        emit({'method': 'turn/completed', 'params': {'turn': {'id': 'turn-1', 'status': 'completed'}}})

    for line in sys.stdin:
        frame = json.loads(line)
        method = frame.get('method')
        if 'id' not in frame:
            continue
        result = {}
        if method in ('thread/start', 'thread/resume'):
            requested = frame.get('params', {}).get('threadId')
            with (root / 'thread-requests.ndjson').open('a') as trace:
                trace.write(json.dumps({'pid': os.getpid(), 'method': method, 'thread_id': requested}) + '\n')
            if method == 'thread/resume':
                thread = requested
            result = {'thread': {'id': thread}}
        elif method == 'turn/start':
            result = {'turn': {'id': 'turn-1', 'status': 'inProgress'}}
        emit({'id': frame['id'], 'result': result})
        if method == 'turn/start':
            threading.Thread(target=complete, daemon=True).start()
            events.sendto(json.dumps({'event': 'mid_turn', 'pid': os.getpid()}).encode(), endpoint)
    """
  end
end
