defmodule Aiur.AgentEnvironment.UserSliceTest do
  use Aiur.TestSupport, async: false

  @moduletag skip: :os.type() != {:unix, :linux}

  alias Aiur.AgentEnvironment
  alias Aiur.AgentEnvironment.UserSlice
  alias Aiur.AgentEnvironment.UserSlice.Supervisor, as: SliceSupervisor
  alias Aiur.Application.ProjectChildren
  alias Aiur.AppServer.{Adapter, Transport}
  alias Aiur.Claude.Repl.Command, as: ReplCommand
  alias Aiur.Config
  alias Aiur.Config.SettingsSnapshot
  alias Aiur.Gateway.Capacity
  alias Aiur.Issue
  alias Aiur.Orchestrator.{MachineGrant, State}
  alias Aiur.Project
  alias Aiur.Project.Context

  setup do
    root = Aiur.TestSupport.tmp_root!("user-slice")
    File.mkdir_p!(root)
    log = Path.join(root, "calls")
    runner = Path.join(root, "systemd-run")
    systemctl = Path.join(root, "systemctl")
    old_path = System.get_env("PATH")
    true_command = System.find_executable("true")

    executable(runner, """
    printf 'run %s\\n' "$*" >> #{Aiur.Shell.escape(log)}
    while [ "$1" != "--" ]; do shift; done
    shift
    [ "$1" = #{Aiur.Shell.escape(true_command)} ] || printf 'scoped\\n'
    exec "$@"
    """)

    executable(systemctl, "printf 'ctl %s\\n' \"$*\" >> #{Aiur.Shell.escape(log)}\n")
    System.put_env("PATH", root <> ":" <> old_path)

    on_exit(fn ->
      System.put_env("PATH", old_path)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    %{root: root, log: log, runner: runner, systemctl: systemctl}
  end

  defp executable(path, body) do
    File.write!(path, "#!/bin/sh\n" <> body)
    File.chmod!(path, 0o755)
  end

  defp project(id), do: %Project{id: id, repo: id, config_path: "/tmp/unused", state_root: "/tmp/unused"}
  defp unit(id), do: "aiur-project-#{:crypto.hash(:sha256, id) |> Base.encode16(case: :lower)}.slice"

  defp wrapped(runner, id, executable \\ "/bin/echo", args \\ []) do
    {runner,
     [
       "--user",
       "--scope",
       "--quiet",
       "--collect",
       "--expand-environment=no",
       "--slice=#{unit(id)}",
       "--",
       executable | args
     ]}
  end

  test "project demand feeds the weight used to wrap a local worker", %{runner: runner, log: log} do
    settings = Config.settings!() |> put_in([Access.key(:build_queue), Access.key(:project_effort_weight)], 7)
    start_supervised!(UserSlice)
    start_supervised!({Capacity, ceiling: 2, projects: %{"o/a" => nil}, clock: fn -> 0 end})
    Context.put(project("o/a"))
    Process.put({SettingsSnapshot, :settings}, {"o/a", {:ok, settings}})
    issue = %Issue{id: "1", identifier: "1", title: "ready", state: "todo", selected_backend: "codex"}
    state = %State{max_concurrent_agents: 2, effective_concurrent_agents: 2}
    assert ^state = MachineGrant.report_demand(state, [issue])
    assert AgentEnvironment.worker_launch("/bin/echo", ["ok"], nice: 0) == wrapped(runner, "o/a", "/bin/echo", ["ok"])
    calls = File.read!(log)
    assert calls =~ "ctl --user start #{unit("o/a")}\n"
    assert calls =~ "ctl --user set-property --runtime #{unit("o/a")} CPUWeight=10000\n"
  end

  test "weight edits and removed projects update existing slices without repeating the probe", %{runner: runner, log: log} do
    start_supervised!(UserSlice)
    Context.put(project("o/a"))
    assert :ok = UserSlice.report("o/a", 7)
    assert UserSlice.wrap("/bin/echo", []) == wrapped(runner, "o/a")
    assert :ok = UserSlice.report("o/b", 3)
    assert UserSlice.wrap("/bin/echo", []) == wrapped(runner, "o/a")
    calls = File.read!(log)
    assert calls =~ "ctl --user set-property --runtime #{unit("o/a")} CPUWeight=10000\n"
    assert calls =~ "ctl --user set-property --runtime #{unit("o/b")} CPUWeight=4285\n"
    assert :ok = UserSlice.report("o/b", 9)
    assert UserSlice.wrap("/bin/echo", []) == wrapped(runner, "o/a")
    assert File.read!(log) =~ "ctl --user set-property --runtime #{unit("o/a")} CPUWeight=7777\n"
    assert :ok = UserSlice.forget("o/b")
    assert UserSlice.wrap("/bin/echo", []) == wrapped(runner, "o/a")

    assert List.last(String.split(File.read!(log), "\n", trim: true)) ==
             "ctl --user set-property --runtime #{unit("o/a")} CPUWeight=10000"

    assert length(Regex.scan(~r/^run /m, File.read!(log))) == 1
  end

  test "normalization handles large integers and clamps a small share to one", %{runner: runner, log: log} do
    start_supervised!(UserSlice)
    Context.put(project("o/a"))
    assert :ok = UserSlice.report("o/a", Integer.pow(10, 100))
    assert :ok = UserSlice.report("o/b", 1)
    assert UserSlice.wrap("/bin/echo", []) == wrapped(runner, "o/a")
    calls = File.read!(log)
    assert calls =~ "ctl --user set-property --runtime #{unit("o/a")} CPUWeight=10000\n"
    assert calls =~ "ctl --user set-property --runtime #{unit("o/b")} CPUWeight=1\n"
  end

  @tag capture_log: true
  test "a launch after the weight manager restarts restores its project weight", %{runner: runner, log: log} do
    settings = Config.settings!() |> put_in([Access.key(:build_queue), Access.key(:project_effort_weight)], 7)
    supervisor = start_supervised!(SliceSupervisor)
    assert :ok = UserSlice.report("o/a", 7)
    old = Process.whereis(UserSlice)
    :erlang.trace(supervisor, true, [:receive])
    Process.exit(old, :kill)
    assert_receive {:trace, ^supervisor, :receive, {:EXIT, ^old, :killed}}, 1_000
    [{UserSlice, manager, :worker, _}] = Supervisor.which_children(supervisor)
    assert is_pid(manager) and manager != old
    :erlang.trace(supervisor, false, [:receive])
    Context.put(project("o/a"))
    Process.put({SettingsSnapshot, :settings}, {"o/a", {:ok, settings}})
    assert UserSlice.wrap("/bin/echo", []) == wrapped(runner, "o/a")
    assert File.read!(log) =~ "ctl --user set-property --runtime #{unit("o/a")} CPUWeight=10000\n"
  end

  test "a worker waits for the manager to apply its initial weight", %{runner: runner} = paths do
    {manager, fifo} = blocked_update(paths)

    task =
      Task.async(fn ->
        Context.put(project("o/a"))
        UserSlice.wrap("/bin/echo", [])
      end)

    assert_receive {:trace, ^manager, :receive, {:"$gen_call", _from, :ready}}, 1_000
    assert %{waiters: [{waiter, _} | _]} = :sys.get_state(manager)
    assert waiter == task.pid
    ref = task.ref
    refute_received {^ref, _}
    File.write!(fifo, "continue\n")
    assert Task.await(task, 3_000) == wrapped(runner, "o/a")
    :erlang.trace(manager, false, [:receive])
  end

  test "a stalled weight update gives up waiting and launches without a scope", paths do
    {manager, fifo} = blocked_update(paths)

    task =
      Task.async(fn ->
        Context.put(project("o/a"))
        UserSlice.wrap("/bin/echo", ["ok"])
      end)

    assert_receive {:trace, ^manager, :receive, {:"$gen_call", _from, :ready}}, 1_000
    assert Task.await(task, 3_000) == {"/bin/echo", ["ok"]}
    File.write!(fifo, "continue\n")
    :erlang.trace(manager, false, [:receive])
  end

  defp blocked_update(%{root: root, systemctl: systemctl}) do
    fifo = Path.join(root, "continue")
    assert {_, 0} = System.cmd("mkfifo", [fifo])

    executable(systemctl, """
    if [ "$2" = set-property ]; then
      printf 'updating\\n'
      read -r ignored < #{Aiur.Shell.escape(fifo)}
    fi
    """)

    manager = start_supervised!(UserSlice)
    :erlang.trace(manager, true, [:receive])
    assert :ok = UserSlice.report("o/a", 7)
    assert_receive {:trace, ^manager, :receive, {_port, {:data, "updating\n"}}}, 1_000
    {manager, fifo}
  end

  @tag capture_log: true
  test "a failed weight update starts the worker without a scope", %{systemctl: systemctl} do
    executable(systemctl, "[ \"$2\" != set-property ]\n")
    start_supervised!(UserSlice)
    assert :ok = UserSlice.report("o/a", 7)
    Context.put(project("o/a"))
    assert {"/bin/echo", ["ok"]} = UserSlice.wrap("/bin/echo", ["ok"])
  end

  test "an unavailable manager is cached and starts workers without a scope", %{runner: runner, log: log} do
    executable(runner, "printf 'probe\\n' >> #{Aiur.Shell.escape(log)}\nexit 1\n")
    start_supervised!(UserSlice)
    assert :ok = UserSlice.report("o/a", 7)
    Context.put(project("o/a"))
    assert {"/bin/echo", ["ok"]} = UserSlice.wrap("/bin/echo", ["ok"])
    assert :ok = UserSlice.report("o/b", 3)
    assert :ok = UserSlice.forget("o/b")
    assert {"/bin/echo", ["ok"]} = UserSlice.wrap("/bin/echo", ["ok"])
    assert File.read!(log) == "probe\n"
  end

  test "missing tools start workers without a scope", %{root: root} do
    empty = Path.join(root, "empty")
    File.mkdir_p!(empty)
    System.put_env("PATH", empty)
    start_supervised!(UserSlice)
    assert :ok = UserSlice.report("o/a", 7)
    Context.put(project("o/a"))
    assert {"/bin/echo", ["ok"]} = UserSlice.wrap("/bin/echo", ["ok"])
  end

  test "Claude's tmux command carries a project scope before its normal exec", %{runner: runner} do
    settings = Config.settings!()
    start_supervised!(UserSlice)
    assert :ok = UserSlice.report("o/a", 7)
    Context.put(project("o/a"))
    Process.put({SettingsSnapshot, :settings}, {"o/a", {:ok, settings}})
    command = ReplCommand.build_command("/ws", nil, nil, false, "rc", nil, nil, nice: 0)
    assert command =~ "exec '#{runner}' '--user' '--scope'"
    assert command =~ "'--expand-environment=no' '--slice=#{unit("o/a")}'"
    assert command =~ " '--' claude --permission-mode"
  end

  test "a scoped app-server launch keeps the worker's recorded OS pid", %{root: root} do
    settings = Config.settings!()
    start_supervised!(UserSlice)
    assert :ok = UserSlice.report("o/a", 7)
    Context.put(project("o/a"))
    Process.put({SettingsSnapshot, :settings}, {"o/a", {:ok, settings}})

    assert {:ok, port} = Adapter.start_port(root, "printf 'agent %s\\n' \"$$\"; read -r _", fn _ -> :ok end, relay: false)
    assert_receive {^port, {:data, {:eol, "scoped"}}}, 5_000
    assert_receive {^port, {:data, {:eol, "agent " <> pid}}}, 5_000
    assert {:os_pid, os_pid} = Transport.os_pid(port)
    assert pid == Integer.to_string(os_pid)
    Transport.close(port)
  end

  test "the detached relay carries the caller's project scope to the worker", %{root: root} do
    settings = Config.settings!() |> put_in([Access.key(:agent), Access.key(:relay)], true)
    start_supervised!(UserSlice)
    assert :ok = UserSlice.report("o/a", 7)
    Context.put(project("o/a"))
    Process.put({SettingsSnapshot, :settings}, {"o/a", {:ok, settings}})

    assert {:ok, relay} = Adapter.start_port(root, "printf 'agent %s\\n' \"$$\"; read -r _", fn _ -> :ok end)
    assert is_pid(relay)
    assert_receive {^relay, {:data, {:eol, "scoped"}}}, 5_000
    :ok = Transport.acknowledge(relay)
    assert_receive {^relay, {:data, {:eol, "agent " <> pid}}}, 5_000
    assert pid == Integer.to_string(Transport.metadata(relay).provider_pid)
    :ok = Transport.acknowledge(relay)
    Transport.close(relay)
  end

  @tag capture_log: true
  test "a crash-looping weight manager never restarts project siblings" do
    spec = Enum.find(ProjectChildren.machine_children(true), &match?(%{id: SliceSupervisor}, &1))
    sentinel = %{id: :sentinel, start: {Agent, :start_link, [fn -> :alive end]}}
    root = start_supervised!(%{id: :slice_test_root, start: {Supervisor, :start_link, [[spec, sentinel], [strategy: :rest_for_one]]}, type: :supervisor})
    children = Supervisor.which_children(root)
    {SliceSupervisor, slice_sup, :supervisor, _} = Enum.find(children, &(elem(&1, 0) == SliceSupervisor))
    {:sentinel, original, :worker, _} = Enum.find(children, &(elem(&1, 0) == :sentinel))
    old = Process.whereis(UserSlice)
    :erlang.trace(slice_sup, true, [:receive])
    :erlang.trace(root, true, [:receive])

    Enum.reduce(1..4, old, fn attempt, current ->
      Process.exit(current, :kill)
      assert_receive {:trace, ^slice_sup, :receive, {:EXIT, ^current, :killed}}, 1_000

      if attempt < 4 do
        [{UserSlice, replacement, :worker, _}] = Supervisor.which_children(slice_sup)
        assert is_pid(replacement) and replacement != current
        replacement
      else
        assert_receive {:trace, ^root, :receive, {:EXIT, ^slice_sup, :shutdown}}, 1_000
        current
      end
    end)

    :erlang.trace(root, false, [:receive])
    assert {:sentinel, ^original, :worker, _} = Enum.find(Supervisor.which_children(root), &(elem(&1, 0) == :sentinel))
  end
end
