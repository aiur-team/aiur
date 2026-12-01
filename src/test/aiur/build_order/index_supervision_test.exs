defmodule Aiur.BuildOrder.IndexSupervisionTest do
  use ExUnit.Case, async: false
  use Aiur.TestSupport
  import Aiur.TestSupport.BuildHome.IndexParts, only: [parts: 0]

  alias AiurWeb.Build.IndexSupervisor

  test "index follows interactive children before the optional backfill writer and is absent without dashboard" do
    modules = modules(build_index?: true)

    assert Enum.take(Enum.drop_while(modules, &(&1 != IndexSupervisor)), 3) ==
             [IndexSupervisor, Aiur.BuildOrder.History.LabelBackfill, Aiur.Orchestrator.UnresponsiveWatchdog]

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
    receive_barrier({:index_started, first_index, workers})

    last_index =
      Enum.reduce(1..10, first_index, fn _, index ->
        Process.exit(index, :kill)
        receive_barrier({:index_started, replacement, ^workers})
        replacement
      end)

    workers_ref = Process.monitor(workers)
    Process.exit(last_index, :kill)
    receive_barrier({:DOWN, ^workers_ref, :process, ^workers, :shutdown})
    assert Process.alive?(index_supervisor)
    assert [{:later, ^later, _, _}, {IndexSupervisor, ^index_supervisor, :supervisor, _}, {:earlier, ^earlier, _, _}] = Supervisor.which_children(top)

    Process.exit(earlier, :kill)
    receive_barrier({:index_started, recovered_index, _workers})
    assert Process.alive?(recovered_index)
    assert [{:later, _, _, _}, {IndexSupervisor, new_supervisor, :supervisor, _}, {:earlier, _, _, _}] = Supervisor.which_children(top)
    assert new_supervisor != index_supervisor
  end

  test "application supervisor restarts the build index supervisor" do
    top = start_tree([index_entry()])
    receive_barrier({:index_started, _index, _workers})
    assert [{IndexSupervisor, supervisor_pid, :supervisor, _}] = Supervisor.which_children(top)

    assert :ok = Supervisor.stop(supervisor_pid, :shutdown)
    receive_barrier({:index_started, replacement_index, _workers})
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
        # During init, before starting any read tasks, the supervisor owns the only link.
        {:links, [supervisor]} = Process.info(self(), :links)
        send(parent, {:index_started, self(), supervisor})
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

  defp modules(opts) do
    Aiur.Application.child_specs([interactive_cli?: true, headless?: false, dashboard?: true] ++ opts)
    |> Enum.map(fn
      {module, _} -> module
      module -> module
    end)
  end
end
