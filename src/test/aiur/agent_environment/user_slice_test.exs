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

  defp project(id), do: %Project{id: id, repo: id, config_path: "/tmp/unused", state_root: "/tmp/unused"}
  defp slug(id), do: :crypto.hash(:sha256, id) |> Base.encode16(case: :lower)

  test "the native policy normalizes and validates CPU weights" do
    root = Aiur.TestSupport.tmp_root!("user-slice-rust")
    File.mkdir_p!(root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    source = Path.expand("../../../lib/aiur/agent_environment/user_slice.rs", __DIR__)
    binary = Path.join(root, "user-slice-tests")
    assert {_, 0} = System.cmd("rustc", ["--edition=2021", "--test", source, "-o", binary], stderr_to_stdout: true)
    assert {output, 0} = System.cmd(binary, [])
    assert output =~ "2 passed; 0 failed"
  end

  test "project demand feeds the weight used to wrap a local worker" do
    settings = Config.settings!() |> put_in([Access.key(:build_queue), Access.key(:project_effort_weight)], 7)
    manager = start_supervised!({UserSlice, native: "/bin/echo"})
    :erlang.trace(manager, true, [:receive])
    start_supervised!({Capacity, ceiling: 2, projects: %{"o/a" => nil}, clock: fn -> 0 end})
    Context.put(project("o/a"))
    Process.put({SettingsSnapshot, :settings}, {"o/a", {:ok, settings}})
    issue = %Issue{id: "1", identifier: "1", title: "ready", state: "todo", selected_backend: "codex"}
    state = %State{max_concurrent_agents: 2, effective_concurrent_agents: 2}
    assert ^state = MachineGrant.report_demand(state, [issue])
    id = slug("o/a")

    assert_receive {:trace, ^manager, :receive, {_port, {:data, "update " <> update}}}, 1_000
    assert update == "#{id}=7\n"
    :erlang.trace(manager, false, [:receive])
    assert {"/bin/echo", ["run", ^id, "--", "/bin/echo", "ok"]} = AgentEnvironment.worker_launch("/bin/echo", ["ok"], nice: 0)
  end

  test "weight edits and removed projects update existing slices without a restart" do
    root = Aiur.TestSupport.tmp_root!("user-slice-updates")
    File.mkdir_p!(root)
    native = Path.join(root, "weights")
    File.write!(native, "#!/bin/sh\nprintf '%s\\n' \"$*\"\n")
    File.chmod!(native, 0o755)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    manager = start_supervised!({UserSlice, native: native})
    :erlang.trace(manager, true, [:receive])
    a = slug("o/a")
    b = slug("o/b")
    assert :ok = UserSlice.report("o/a", 7)
    assert_receive {:trace, ^manager, :receive, {_port, {:data, first_update}}}, 1_000
    assert first_update == "update #{a}=7\n"
    assert :ok = UserSlice.report("o/b", 3)
    assert_receive {:trace, ^manager, :receive, {_port, {:data, second_update}}}, 1_000
    assert second_update == "update #{a}=7 #{b}=3\n"
    Context.put(project("o/a"))
    assert {^native, ["run", ^a, "--", "/bin/echo"]} = UserSlice.wrap("/bin/echo", [])
    assert :ok = UserSlice.report("o/b", 9)
    assert_receive {:trace, ^manager, :receive, {_port, {:data, third_update}}}, 1_000
    assert third_update == "update #{a}=7 #{b}=9\n"
    assert {^native, ["run", ^a, "--", "/bin/echo"]} = UserSlice.wrap("/bin/echo", [])
    assert :ok = UserSlice.forget("o/b")
    assert_receive {:trace, ^manager, :receive, {_port, {:data, final_update}}}, 1_000
    assert final_update == "update #{a}=7\n"
    :erlang.trace(manager, false, [:receive])
    assert {^native, ["run", ^a, "--", "/bin/echo"]} = UserSlice.wrap("/bin/echo", [])
  end

  @tag capture_log: true
  test "a launch after the weight manager restarts restores its project weight" do
    settings = Config.settings!() |> put_in([Access.key(:build_queue), Access.key(:project_effort_weight)], 7)
    supervisor = start_supervised!({SliceSupervisor, native: "/bin/echo"})
    assert :ok = UserSlice.report("o/a", 7)
    old = Process.whereis(UserSlice)
    :erlang.trace(supervisor, true, [:receive])
    Process.exit(old, :kill)
    assert_receive {:trace, ^supervisor, :receive, {:EXIT, ^old, :killed}}, 1_000
    [{UserSlice, manager, :worker, _}] = Supervisor.which_children(supervisor)
    :erlang.trace(supervisor, false, [:receive])
    :erlang.trace(manager, true, [:receive])
    Context.put(project("o/a"))
    Process.put({SettingsSnapshot, :settings}, {"o/a", {:ok, settings}})
    id = slug("o/a")

    assert {"/bin/echo", ["run", ^id, "--", "/bin/echo"]} = UserSlice.wrap("/bin/echo", [])
    assert_receive {:trace, ^manager, :receive, {_port, {:data, "update " <> update}}}, 1_000
    assert update == "#{id}=7\n"
    :erlang.trace(manager, false, [:receive])
  end

  test "a worker waits for the manager to apply its initial weight" do
    root = Aiur.TestSupport.tmp_root!("user-slice-initial-weight")
    File.mkdir_p!(root)
    fifo = Path.join(root, "continue")
    native = Path.join(root, "scope")
    assert {_, 0} = System.cmd("mkfifo", [fifo])
    File.write!(native, "#!/bin/sh\nprintf 'updating\\n'\nread -r ignored < #{Aiur.Shell.escape(fifo)}\n")
    File.chmod!(native, 0o755)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    manager = start_supervised!({UserSlice, native: native})
    :erlang.trace(manager, true, [:receive])
    assert :ok = UserSlice.report("o/a", 7)
    assert_receive {:trace, ^manager, :receive, {_port, {:data, "updating\n"}}}, 1_000

    task =
      Task.async(fn ->
        Context.put(project("o/a"))
        UserSlice.wrap("/bin/echo", [])
      end)

    assert_receive {:trace, ^manager, :receive, {:"$gen_call", _from, :ready}}, 1_000
    ref = task.ref
    refute_received {^ref, _}
    File.write!(fifo, "continue\n")
    id = slug("o/a")
    assert {^native, ["run", ^id, "--", "/bin/echo"]} = Task.await(task, 5_000)
    :erlang.trace(manager, false, [:receive])
  end

  @tag capture_log: true
  test "a failed weight update starts the worker without a scope" do
    start_supervised!({UserSlice, native: "/bin/false"})
    assert :ok = UserSlice.report("o/a", 7)
    Context.put(project("o/a"))
    assert {"/bin/echo", ["ok"]} = UserSlice.wrap("/bin/echo", ["ok"])
  end

  test "Claude's tmux command can carry a project scope before its normal exec" do
    settings = Config.settings!()
    start_supervised!({UserSlice, native: "/bin/true"})
    assert :ok = UserSlice.report("o/a", 7)
    Context.put(project("o/a"))
    Process.put({SettingsSnapshot, :settings}, {"o/a", {:ok, settings}})
    command = ReplCommand.build_command("/ws", nil, nil, false, "rc", nil, nil, nice: 0)
    assert command =~ "exec '/bin/true' 'run' '#{slug("o/a")}'"
    assert command =~ " '--' claude --permission-mode"
  end

  test "a scoped app-server launch keeps the worker's recorded OS pid" do
    settings = Config.settings!()
    root = Aiur.TestSupport.tmp_root!("user-slice-launch")
    File.mkdir_p!(root)
    native = Path.join(root, "scope")
    File.write!(native, "#!/bin/sh\n[ \"$1\" = update ] && exit 0\nprintf 'scoped\\n'\nwhile [ \"$1\" != -- ]; do shift; done\nshift\nexec \"$@\"\n")
    File.chmod!(native, 0o755)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    start_supervised!({UserSlice, native: native})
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

  test "the detached relay carries the caller's project scope to the worker" do
    settings = Config.settings!() |> put_in([Access.key(:agent), Access.key(:relay)], true)
    root = Aiur.TestSupport.tmp_root!("user-slice-relay")
    File.mkdir_p!(root)
    native = Path.join(root, "scope")
    File.write!(native, "#!/bin/sh\n[ \"$1\" = update ] && exit 0\nprintf 'scoped\\n'\nwhile [ \"$1\" != -- ]; do shift; done\nshift\nexec \"$@\"\n")
    File.chmod!(native, 0o755)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    start_supervised!({UserSlice, native: native})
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

  test "a pending scope job cannot start the worker or overwrite newer weights" do
    root = Aiur.TestSupport.tmp_root!("user-slice-pending-job")
    File.mkdir_p!(root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    source = Path.expand("../../fixtures/user_slice/fake_systemd.c", __DIR__)
    library = Path.join(root, "libsystemd.so.0")
    log = Path.join(root, "calls")
    assert {_, 0} = System.cmd("cc", ["-shared", "-fPIC", source, "-o", library])
    native = Application.app_dir(:aiur, "priv/agent-user-slice")
    env = [{"LD_LIBRARY_PATH", root}, {"SLICE_TEST_LOG", log}]

    assert {_, 0} = System.cmd(native, ["update", "a1=3", "b1=7"], env: env, stderr_to_stdout: true)
    assert {output, status} = System.cmd(native, ["run", "a1", "--", "/bin/echo", "worker-started"], env: env, stderr_to_stdout: true)
    assert status != 0
    refute output =~ "worker-started"
    assert File.read!(log) == "SetUnitProperties\nSetUnitProperties\nStartTransientUnit\n"
  end

  test "an unavailable systemd library still execs the worker in place" do
    root = Aiur.TestSupport.tmp_root!("user-slice-missing-library")
    File.mkdir_p!(root)
    source = Path.join(root, "empty.c")
    File.write!(source, "void unused(void) {}\n")
    library = Path.join(root, "libsystemd.so.0")
    assert {_, 0} = System.cmd("cc", ["-shared", "-fPIC", source, "-o", library])
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    native = Application.app_dir(:aiur, "priv/agent-user-slice")

    port =
      Port.open({:spawn_executable, native}, [
        :binary,
        :exit_status,
        :stderr_to_stdout,
        {:line, 1_024},
        args: ["run", "a1", "--", "/bin/sh", "-c", "printf 'worker %s\\n' \"$$\"; read -r _"],
        env: [{~c"LD_LIBRARY_PATH", String.to_charlist(root)}]
      ])

    assert_receive {^port, {:data, {:eol, "worker " <> pid}}}, 5_000
    assert {:os_pid, os_pid} = Port.info(port, :os_pid)
    assert pid == Integer.to_string(os_pid)
    Port.close(port)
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
