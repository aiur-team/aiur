defmodule Aiur.AgentEnvironment.ScopedServeReaperTest do
  use ExUnit.Case, async: false

  alias Aiur.{ProcessIdentity, ProcessReaper, ProcessTree}

  @moduletag :real_proc
  @engine Path.expand("../../../../packaging/npm/aiur-cli/libexec/aiur-engine.sh", __DIR__)

  setup do
    root = Aiur.TestSupport.tmp_root!("scoped-serve-reaper")
    File.mkdir_p!(root)
    previous = Application.get_env(:aiur, :process_reaper_registrations)
    Application.put_env(:aiur, :process_reaper_registrations, true)
    on_exit(fn -> Application.put_env(:aiur, :process_reaper_registrations, previous) end)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    name = Module.concat(__MODULE__, :"Reaper#{System.unique_integer([:positive])}")
    pidfile = Path.join(root, "agents")
    File.write!(pidfile, "")
    start_supervised!({ProcessReaper, name: name, pidfile: pidfile})
    %{root: root, pidfile: pidfile, reaper: name}
  end

  test "stop reaps scoped agents and serves with descendants in separate sessions", ctx do
    agent = launch_scoped_process(ctx, :agent)
    serve = launch_scoped_process(ctx, :serve)

    script = ~S"""
    source "$AIUR_ENGINE"
    resolve_release() { :; }
    aiur_resolve_identity() { :; }
    probe_node_liveness() { printf up; }
    kill_beams_matching() { :; }
    reap_workspace_cwd_from_file() { :; }
    reap_stale_manual_smoke() { :; }
    sweep_dead_tmux_sockets() { :; }
    sweep_stale_tmp_artifacts() { :; }
    warn_other_aiur_daemons() { :; }
    cleanup_test_private_state() { :; }
    tmux() { return 1; }
    AIUR_PROJECT_ROOT="$ROOT"
    AIUR_PROJECT_ROOT_SOURCE=env
    AIUR_AGENT_TMPFILE="$PIDFILE"
    write_aiur_instance_record aiur-scoped-test aiur-scoped-test
    unset AIUR_AGENT_TMPFILE
    cmd_stop
    """

    assert {output, 0} = run_engine(script, ctx)
    assert_reaped(agent, output)
    assert_reaped(serve, output)
  end

  test "BEAM-death watchdog reaps scoped agents and serves with descendants in separate sessions", ctx do
    agent = launch_scoped_process(ctx, :agent)
    serve = launch_scoped_process(ctx, :serve)
    pattern = "absent-scoped-test-beam-#{System.unique_integer([:positive])}"

    script = ~S"""
    source "$AIUR_ENGINE"
    start_beam_death_watchdog "$BEAM_PATTERN" "" "$PIDFILE" 0.01 1
    """

    assert {output, 0} = run_engine(script, ctx, [{"BEAM_PATTERN", pattern}])
    watchdog = output |> String.trim() |> String.to_integer()
    on_exit(fn -> ProcessTree.graceful_kill_tree(watchdog) end)
    assert_reaped(agent)
    assert_reaped(serve)
  end

  test "foreground cleanup leaves scoped serves alive until the BEAM stops", ctx do
    agent = launch_scoped_process(ctx, :agent)
    serve = launch_scoped_process(ctx, :serve)
    {_, agent_pid, _, _} = agent
    {_, serve_pid, _, _} = serve

    script = ~S"""
    source "$AIUR_ENGINE"
    kill_beams_matching() { kill -0 "$SERVE_PID" || exit 72; ! kill -0 "$AGENT_PID" || exit 73; echo 'serve alive; agent gone'; }
    reap_workspace_cwd_from_file() { :; }
    sweep_dead_tmux_sockets() { :; }
    sweep_stale_tmp_artifacts() { :; }
    cleanup_test_launch_private_state() { :; }
    release_aiur_launch_lock() { :; }
    aiur_instance_record_path() { printf '%s' "$ROOT/record"; }
    _session_node=scoped-test
    _session_pidfile="$PIDFILE"
    session_cleanup
    """

    env = [{"SERVE_PID", Integer.to_string(serve_pid)}, {"AGENT_PID", Integer.to_string(agent_pid)}]
    assert {output, 0} = run_engine(script, ctx, env)
    assert output =~ "serve alive; agent gone"
    assert_reaped(agent, output)
    assert_reaped(serve, output)
  end

  # This fake only models scope mode's exec; no user manager or unit is started.
  defp launch_scoped_process(ctx, kind) do
    directory = Path.join(ctx.root, Atom.to_string(kind))
    File.mkdir_p!(directory)
    run = Path.join(directory, "systemd-run")
    worker = Path.join(directory, "opencode-worker.py")

    File.write!(run, "#!/bin/sh\nwhile [ \"$1\" != -- ]; do shift; done\nshift\nexec \"$@\"\n")
    File.chmod!(run, 0o755)
    File.write!(worker, worker_source())

    port =
      Port.open({:spawn_executable, run}, [
        :binary,
        :exit_status,
        :stderr_to_stdout,
        {:line, 1_024},
        cd: directory,
        args: ["--user", "--scope", "--quiet", "--collect", "--slice=aiur-project-test.slice", "--", System.find_executable("python3"), worker]
      ])

    {:os_pid, pid} = Port.info(port, :os_pid)
    identity = ProcessIdentity.pidfile_token(pid)
    on_exit(fn -> if identity && ProcessIdentity.pidfile_token(pid) == identity, do: ProcessTree.graceful_kill_tree(pid) end)

    assert_receive {^port, {:data, {:eol, first}}}, 5_000
    assert_receive {^port, {:data, {:eol, second}}}, 5_000
    lines = Map.new([Jason.decode!(first), Jason.decode!(second)], &{&1["role"], &1})
    assert %{"pid" => ^pid, "group" => ^pid} = lines["serve"]
    assert %{"pid" => child, "group" => child} = lines["child"]
    child_identity = ProcessIdentity.pidfile_token(child)
    assert is_binary(child_identity)
    on_exit(fn -> if ProcessIdentity.pidfile_token(child) == child_identity, do: ProcessTree.graceful_kill(child) end)

    :ok = ProcessReaper.register(ctx.reaper, kind, {:os_pid, pid}, comm: "opencode-worker.py")
    {port, pid, child, child_identity}
  end

  defp assert_reaped({port, _pid, child, identity}, message \\ "") do
    assert_receive {^port, {:exit_status, _}}, 5_000, message
    refute ProcessIdentity.pidfile_token(child) == identity
  end

  defp worker_source do
    ~S"""
    import json, os, signal, sys
    child = os.fork()
    if child == 0:
        os.setsid()
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        print(json.dumps({'role': 'child', 'pid': os.getpid(), 'group': os.getpgrp()}), flush=True)
        signal.pause()
    else:
        def terminate(*_):
            os.waitpid(child, 0)
            sys.exit(0)
        signal.signal(signal.SIGTERM, terminate)
        print(json.dumps({'role': 'serve', 'pid': os.getpid(), 'group': os.getpgrp()}), flush=True)
        signal.pause()
    """
  end

  defp run_engine(script, ctx, extra \\ []) do
    runtime = Path.join(ctx.root, "runtime")
    File.mkdir_p!(runtime)

    System.cmd("bash", ["-c", "set -euo pipefail\n" <> script],
      env:
        [
          {"AIUR_ENGINE", @engine},
          {"AIUR_BG_STATE_DIR", Path.join(ctx.root, "state")},
          {"AIUR_RELEASE_NODE", "aiur-scoped-test@127.0.0.1"},
          {"AIUR_INSTANCE_KEY", "scoped-test"},
          {"AIUR_SESSION_PREFIX", "aiur"},
          {"XDG_RUNTIME_DIR", runtime},
          {"ROOT", ctx.root},
          {"PIDFILE", ctx.pidfile}
        ] ++ extra,
      stderr_to_stdout: true
    )
  end
end
