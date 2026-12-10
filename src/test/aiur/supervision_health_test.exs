defmodule Aiur.SupervisionHealthTest do
  use ExUnit.Case, async: false

  alias Aiur.SupervisionHealth

  defmodule Worker do
    use GenServer

    def start_link(opts), do: GenServer.start_link(__MODULE__, :ok, opts)
    def init(:ok), do: {:ok, nil}
  end

  defmodule CrashWorker do
    use GenServer

    def start_link(opts), do: GenServer.start_link(__MODULE__, opts, name: __MODULE__)
    def crash, do: GenServer.cast(__MODULE__, :crash)

    def init(opts) do
      send(opts[:notify], {:crash_worker_started, self()})
      {:ok, nil}
    end

    def handle_cast(:crash, state), do: {:stop, :boom, state}
  end

  defmodule CrashLoopSupervisor do
    use Supervisor

    def start_link(opts), do: Supervisor.start_link(__MODULE__, opts, name: __MODULE__)
    def init([notify]), do: Supervisor.init([{CrashWorker, notify: notify}], strategy: :one_for_one, max_restarts: 1)
  end

  defmodule NestedWorker do
    use GenServer

    def start_link(opts), do: GenServer.start_link(__MODULE__, :ok, opts)
    def init(:ok), do: {:ok, nil}
  end

  defmodule NestedSupervisor do
    use Supervisor

    def start_link(opts), do: Supervisor.start_link(__MODULE__, opts, name: __MODULE__)
    def init(_opts), do: Supervisor.init([{NestedWorker, name: NestedWorker, restart: :temporary}], strategy: :one_for_one)
  end

  test "derives expected processes from specs and records a missing child termination" do
    specs = [{Worker, name: Worker, restart: :temporary}]
    {:ok, supervisor} = Supervisor.start_link(specs, strategy: :one_for_one)

    on_exit(fn -> stop_supervisor(supervisor) end)

    assert %{expected: 1, healthy: 1, missing: []} = SupervisionHealth.check(supervisor, specs)

    test_pid = self()

    {:ok, health} =
      SupervisionHealth.start_link(
        name: nil,
        supervisor: supervisor,
        expected_children: specs,
        check_interval: 60_000,
        alert_fun: fn snapshot, _missing -> send(test_pid, {:supervision_alert, snapshot}) end
      )

    assert {:ok, %{healthy: 1}} = SupervisionHealth.status(health)
    assert :ok = Supervisor.terminate_child(supervisor, Worker)
    send(health, :check)

    assert_receive {:supervision_alert, %{expected: 1, healthy: 0, missing: [%{id: Worker, reason: :shutdown}]}}, 2_000
    assert {:ok, snapshot} = SupervisionHealth.status(health)
    assert SupervisionHealth.format(snapshot) == "SUPERVISION 0/1 — Aiur.SupervisionHealthTest.Worker DOWN (last termination: :shutdown)"

    assert {:ok, _worker} = Supervisor.restart_child(supervisor, Worker)
    send(health, :check)
    assert_receive {:supervision_alert, %{expected: 1, healthy: 1, missing: []}}, 2_000
  end

  test "reports a child supervisor that exits after restart intensity exhaustion" do
    test_pid = self()

    specs = [
      %{id: CrashLoopSupervisor, start: {CrashLoopSupervisor, :start_link, [[test_pid]]}, restart: :temporary, type: :supervisor}
    ]

    {:ok, supervisor} = Supervisor.start_link(specs, strategy: :one_for_one)

    on_exit(fn -> stop_supervisor(supervisor) end)

    {:ok, health} =
      SupervisionHealth.start_link(
        name: nil,
        supervisor: supervisor,
        expected_children: specs,
        check_interval: 60_000,
        alert_fun: fn snapshot, _missing -> send(test_pid, {:supervision_alert, snapshot}) end
      )

    assert {:ok, %{healthy: 2}} = SupervisionHealth.status(health)
    first_pid = Process.whereis(CrashWorker)
    assert_receive {:crash_worker_started, ^first_pid}, 2_000
    first_ref = Process.monitor(first_pid)
    assert :ok = CrashWorker.crash()
    assert_receive {:DOWN, ^first_ref, :process, ^first_pid, :boom}, 2_000
    assert_receive {:crash_worker_started, new_pid}, 2_000
    refute new_pid == first_pid

    parent_pid = Process.whereis(CrashLoopSupervisor)
    parent_ref = Process.monitor(parent_pid)
    assert :ok = CrashWorker.crash()
    assert_receive {:DOWN, ^parent_ref, :process, ^parent_pid, :shutdown}, 2_000

    assert {:ok, %{healthy: 0}} = SupervisionHealth.status(health)

    assert_receive {:supervision_alert, %{healthy: 0, missing: [%{id: CrashLoopSupervisor, reason: :shutdown} | _]}}, 2_000
    assert {:ok, snapshot} = SupervisionHealth.status(health)
    assert SupervisionHealth.format(snapshot) =~ "CrashLoopSupervisor DOWN (last termination: :shutdown)"
  end

  test "walks fixed children of nested supervisors" do
    specs = [{NestedSupervisor, restart: :temporary}]
    {:ok, supervisor} = Supervisor.start_link(specs, strategy: :one_for_one)

    on_exit(fn -> stop_supervisor(supervisor) end)

    assert %{expected: 2, healthy: 2, missing: []} = SupervisionHealth.check(supervisor, specs)
    assert :ok = Supervisor.terminate_child(NestedSupervisor, NestedWorker)

    assert %{expected: 2, healthy: 1, missing: [missing]} = SupervisionHealth.check(supervisor, specs)
    assert missing.path == [NestedSupervisor, NestedWorker]
    assert SupervisionHealth.format(%{expected: 2, healthy: 1, missing: [missing]}) =~ "NestedSupervisor/Aiur.SupervisionHealthTest.NestedWorker DOWN"
  end

  test "retains a degraded snapshot when alert delivery exits" do
    specs = [{Worker, name: nil, restart: :temporary}]
    {:ok, supervisor} = Supervisor.start_link(specs, strategy: :one_for_one)

    on_exit(fn -> stop_supervisor(supervisor) end)

    {:ok, health} =
      SupervisionHealth.start_link(
        name: nil,
        supervisor: supervisor,
        expected_children: specs,
        check_interval: 60_000,
        alert_fun: fn _snapshot, _missing -> exit(:id_generator_down) end
      )

    assert {:ok, %{healthy: 1}} = SupervisionHealth.status(health)
    assert :ok = Supervisor.terminate_child(supervisor, Worker)
    send(health, :check)
    assert {:ok, %{healthy: 0, missing: [%{id: Worker}]}} = SupervisionHealth.status(health)
  end

  test "a temporary task that exited normally is finished, not missing" do
    test_pid = self()
    spec = Supervisor.child_spec({Task, fn -> one_shot(test_pid) end}, id: :one_shot, restart: :temporary)
    {:ok, supervisor} = Supervisor.start_link([spec], strategy: :one_for_one)
    on_exit(fn -> stop_supervisor(supervisor) end)

    {:ok, health} = start_health(supervisor, [spec])
    assert {:ok, %{expected: 1, healthy: 1}} = SupervisionHealth.status(health)

    finish_one_shot(:ok)
    send(health, :check)

    assert {:ok, %{expected: 1, healthy: 1, missing: []}} = SupervisionHealth.status(health)
    # Never observed alive (it finished before the monitor's first check): also not missing.
    assert %{expected: 1, healthy: 1, missing: []} = SupervisionHealth.check(supervisor, [spec])
  end

  test "a temporary task that crashed stays missing with its reason" do
    test_pid = self()
    spec = Supervisor.child_spec({Task, fn -> one_shot(test_pid) end}, id: :one_shot, restart: :temporary)
    {:ok, supervisor} = Supervisor.start_link([spec], strategy: :one_for_one)
    on_exit(fn -> stop_supervisor(supervisor) end)

    {:ok, health} = start_health(supervisor, [spec])
    assert {:ok, %{healthy: 1}} = SupervisionHealth.status(health)

    finish_one_shot(:boom)
    send(health, :check)

    assert {:ok, %{expected: 1, healthy: 0, missing: [%{id: :one_shot, reason: :boom}]}} = SupervisionHealth.status(health)
  end

  test "a permanent child that is down stays missing" do
    specs = [{Worker, name: Worker}]
    {:ok, supervisor} = Supervisor.start_link(specs, strategy: :one_for_one)
    on_exit(fn -> stop_supervisor(supervisor) end)

    assert :ok = Supervisor.terminate_child(supervisor, Worker)
    assert %{expected: 1, healthy: 0, missing: [%{id: Worker}]} = SupervisionHealth.check(supervisor, specs, %{[Worker] => :normal})
  end

  defp one_shot(test_pid) do
    send(test_pid, {:one_shot_started, self()})

    receive do
      :ok -> :ok
      reason -> exit(reason)
    end
  end

  defp finish_one_shot(how) do
    assert_receive {:one_shot_started, pid}, 2_000
    ref = Process.monitor(pid)
    send(pid, how)
    assert_receive {:DOWN, ^ref, :process, ^pid, _reason}, 2_000
  end

  defp start_health(supervisor, specs) do
    SupervisionHealth.start_link(
      name: nil,
      supervisor: supervisor,
      expected_children: specs,
      check_interval: 60_000,
      restart_grace: 60_000,
      alert_fun: fn _snapshot, _missing -> :ok end
    )
  end

  defp stop_supervisor(supervisor) do
    if Process.alive?(supervisor) do
      try do
        Supervisor.stop(supervisor)
      catch
        :exit, _reason -> :ok
      end
    end
  end
end
