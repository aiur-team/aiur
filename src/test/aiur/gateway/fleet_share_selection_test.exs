defmodule Aiur.Gateway.FleetShareSelectionTest do
  use Aiur.DispatcherTestSupport

  alias Aiur.BuildQueue.Hints
  alias Aiur.Gateway.Capacity
  alias Aiur.Orchestrator.Dispatcher.Selection
  alias Aiur.Orchestrator.QueueShare, as: Share

  defmodule FakeTracker do
    def update_issue_state(_id, _state, _opts), do: :ok
  end

  test "a free slot is retried after all rival tickets are owned by another gateway" do
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil})
    now = System.system_time(:millisecond)
    set = fn id, rank -> %{id: id, rank: rank, effort_weight: 1, held: false, unfinished: true, active: false, startable: true, unknown: false, observed_at_ms: now} end
    Hints.publish_sets(%{sets: [set.("q-a", 0), set.("q-b", 1)], members: %{"1" => %{set_id: "q-a"}, "2" => %{set_id: "q-a"}, "9" => %{set_id: "q-b"}, "10" => %{set_id: "q-b"}}, max_age_ms: 120_000})
    a = %{issue("1") | selected_backend: "codex", priority: 1}
    b = %{issue("9") | selected_backend: "codex", priority: 2, labels: ["build-lane:peer"]}
    c = %{issue("10") | selected_backend: "codex", priority: 3, labels: ["build-lane:peer"]}
    low = %{issue("2") | selected_backend: "codex", priority: 4}

    roster = [
      %{instance_id: "local", metadata: %{"version" => 1, "data" => %{"owns" => [], "pool" => true, "dispatching" => true}}},
      %{instance_id: "peer", metadata: %{"version" => 1, "data" => %{"owns" => [%{"label" => "build-lane:peer"}], "pool" => true, "dispatching" => true}}}
    ]

    parent = self()
    worker = start_supervised!({Task, fn -> receive do: (:stop -> :ok) end}, id: :fake_worker)

    opts = [
      fleet_fun: fn _, _ -> {:ok, %{"peer" => %{until: System.monotonic_time(:millisecond) + 30_000, groups: %{"q-a" => 1}}}} end,
      ownership_live_instances_fun: fn -> {:ok, roster} end,
      ownership_instance_id: "local",
      ownership_enabled: false,
      lease_claim_fun: fn _ -> :acquired end,
      issue_fetcher: fn [id] -> {:ok, [Enum.find([a, b, c, low], &(&1.id == id))]} end,
      blocked_by_hydrator: fn value -> {:ok, value} end,
      decision_store: :unavailable_fleet_test_store,
      todo_dispatch_tracker: FakeTracker,
      start_runner_task_fun: fn selected, _, _, _, _ ->
        send(parent, {:started, selected.id})
        {:ok, worker}
      end
    ]

    if is_nil(Process.whereis(Aiur.TaskSupervisor)), do: start_supervised!({Task.Supervisor, name: Aiur.TaskSupervisor})

    state = %State{
      snapshot_key: self(),
      dispatch_cycle_started_at_ms: System.system_time(:millisecond),
      max_concurrent_agents: 1,
      effective_concurrent_agents: 1,
      last_polled_issues: Map.new([a, b, c, low], &{&1.id, &1})
    }

    Share.report(state, [low, a, b, c], opts)
    pending = Selection.choose(state, [low, a, b, c], opts)
    final = pending |> Map.put(:dispatch_cycle_started_at_ms, nil) |> Map.put(:poll_cycles_completed, 1) |> drain()
    assert_receive {:started, "1"}, 1_000
    assert Map.has_key?(final.running, "1")
    assert final.dispatch_declines["9"] == :instance_not_owner
    assert final.dispatch_declines["10"] == :instance_not_owner
  end

  defp drain(%State{tracker_tasks: tasks} = state) when map_size(tasks) == 0, do: state

  defp drain(state) do
    [ref | _] = Map.keys(state.tracker_tasks)
    assert_receive {^ref, result}, 3_000
    {:handled, next} = TrackerTasks.result(state, ref, result)
    drain(next)
  end
end
