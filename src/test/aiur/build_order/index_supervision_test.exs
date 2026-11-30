defmodule Aiur.BuildOrder.IndexSupervisionTest do
  use ExUnit.Case, async: false
  use Aiur.TestSupport
  import Aiur.TestSupport.BuildHome.IndexParts, only: [parts: 0]

  alias AiurWeb.Build.IndexSupervisor

  test "index follows interactive children before the optional backfill writer and is absent without dashboard" do
    modules = modules(build_index?: true)
    assert Enum.take(modules, -3) == [IndexSupervisor, Aiur.BuildOrder.History.LabelBackfill, Aiur.Orchestrator.UnresponsiveWatchdog]
    assert Aiur.Tmux in modules

    without =
      Aiur.Application.child_specs(
        interactive_cli?: true,
        headless?: false,
        dashboard?: false,
        build_index?: true
      )

    refute Enum.any?(without, &(&1 in [AiurWeb.Build.Index, IndexSupervisor]))
  end

  # The shared index stays present for LiveViews, but idle until a subscriber connects.
  test "the shared test index stays idle for other tests' signals to wake" do
    assert IndexSupervisor in modules([])
    assert index = Process.whereis(AiurWeb.Build.Index)
    refute :sys.get_state(index).active?

    send(index, {:build_order_history_changed, :changed})
    refute :sys.get_state(index).active?
  end

  test "exhausted index restarts stay isolated and a cascade brings the index back" do
    top = start_tree([probe(:earlier), index_entry(), probe(:later)])
    [{:later, later, _, _}, {IndexSupervisor, index_supervisor, :supervisor, _}, {:earlier, earlier, _, _}] = Supervisor.which_children(top)
    assert_receive {:index_started, first_index}, 2_000

    last_index =
      Enum.reduce(1..10, first_index, fn _, index ->
        Process.exit(index, :kill)
        assert_receive {:index_started, replacement}, 2_000
        replacement
      end)

    Process.exit(last_index, :kill)
    assert index_workers_stopped?(index_supervisor)
    assert [{:later, ^later, _, _}, {IndexSupervisor, ^index_supervisor, :supervisor, _}, {:earlier, ^earlier, _, _}] = Supervisor.which_children(top)

    Process.exit(earlier, :kill)
    assert_receive {:index_started, recovered_index}, 2_000
    assert Process.alive?(recovered_index)
    assert [{:later, _, _, _}, {IndexSupervisor, new_supervisor, :supervisor, _}, {:earlier, _, _, _}] = Supervisor.which_children(top)
    assert new_supervisor != index_supervisor
  end

  test "application supervisor restarts the build index supervisor" do
    top = start_tree([index_entry()])
    assert_receive {:index_started, _index}, 2_000
    assert [{IndexSupervisor, supervisor_pid, :supervisor, _}] = Supervisor.which_children(top)

    supervisor_ref = Process.monitor(supervisor_pid)
    Process.exit(supervisor_pid, :kill)
    assert_receive {:DOWN, ^supervisor_ref, :process, ^supervisor_pid, :killed}, 2_000
    assert_receive {:index_started, replacement_index}, 2_000
    assert Process.alive?(replacement_index)
    assert [{IndexSupervisor, replacement_supervisor, :supervisor, _}] = Supervisor.which_children(top)
    assert replacement_supervisor != supervisor_pid
  end

  defp index_entry do
    assert IndexSupervisor in modules(build_index?: true)
    parent = self()

    opts = [
      name: nil,
      idle_without_subscribers?: false,
      subscribe: fn ->
        send(parent, {:index_started, self()})
        :ok
      end,
      read: fn _, _, _ -> parts() end,
      timer: fn _, _, _ -> make_ref() end,
      daemon_timer: fn _, _, _ -> make_ref() end,
      daemon_read: fn _ -> %{state: "live", heartbeat_at: 1, observed_at: 2} end
    ]

    {IndexSupervisor, opts}
  end

  defp start_tree(children) do
    start_supervised!(%{id: :isolated_application, start: {Aiur.Application, :start_supervisor, [children]}, type: :supervisor})
  end

  defp probe(id), do: Supervisor.child_spec({Agent, fn -> nil end}, id: id)

  defp index_workers_stopped?(supervisor, attempts \\ 100)
  defp index_workers_stopped?(_supervisor, 0), do: false

  defp index_workers_stopped?(supervisor, attempts) do
    case Supervisor.which_children(supervisor) do
      [] ->
        true

      _children ->
        Process.sleep(10)
        index_workers_stopped?(supervisor, attempts - 1)
    end
  catch
    :exit, _reason -> false
  end

  defp modules(opts) do
    Aiur.Application.child_specs([interactive_cli?: true, headless?: false, dashboard?: true] ++ opts)
    |> Enum.map(fn
      {module, _} -> module
      module -> module
    end)
  end
end
