defmodule Aiur.Orchestrator.QueueShareTest do
  use Aiur.TestSupport, async: false

  alias Aiur.Application.{Children, ProjectChildren}
  alias Aiur.BuildQueue.Hints
  alias Aiur.Config
  alias Aiur.Config.SettingsSnapshot
  alias Aiur.Gateway.Capacity
  alias Aiur.Issue
  alias Aiur.Orchestrator.Dispatcher.Selection
  alias Aiur.Orchestrator.{MachineGrant, State, TrackerTasks}
  alias Aiur.Orchestrator.PauseResume.QueuedResumes
  alias Aiur.Orchestrator.QueueShare, as: Share
  alias Aiur.Orchestrator.WaitingReason.Dispatch, as: WaitingDispatch
  alias Aiur.Project
  alias Aiur.Project.{Context, Table}

  defp issue(id), do: %Issue{id: id, identifier: id, title: "ready", state: "todo", selected_backend: "codex"}

  defp snapshot(weight_a, weight_b) do
    now = System.system_time(:millisecond)
    set = fn id, rank, weight -> %{id: id, rank: rank, effort_weight: weight, held: false, unfinished: true, active: false, startable: true, unknown: false, observed_at_ms: now} end
    members = Map.new(1..16, fn n -> {Integer.to_string(n), %{set_id: if(n <= 8, do: "q-a", else: "q-b"), position: n}} end)
    %{sets: [set.("q-a", 0, weight_a), set.("q-b", 1, weight_b)], members: members, max_age_ms: 120_000}
  end

  test "enabled queues get a per-project broker, never a stray machine broker" do
    settings = Config.settings!() |> put_in([Access.key(:build_queue), Access.key(:enabled)], true)
    Process.put({SettingsSnapshot, :settings}, {Context.current_id(), {:ok, settings}})
    project = Project.from_machine_entry(%{repo: "test/share", config: "/x/config"}, "/x/state")
    opts = [interactive_cli?: false, headless?: true, dashboard?: false, recording?: true]
    single = Children.child_specs(opts ++ [projects: []])
    multi = Children.child_specs(opts ++ [projects: [project]])
    assert Enum.any?(single, &match?(%{id: Share}, &1))
    refute Enum.any?(multi, &match?(%{id: Share}, &1))
    assert Share in ProjectChildren.pollers()
  end

  test "the dispatcher yields when another ready set needs its weighted share" do
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil, clock: fn -> 0 end})
    Hints.publish_sets(snapshot(7, 1))
    state = %State{max_concurrent_agents: 8, effective_concurrent_agents: 8}
    issues = Enum.map(1..16, &issue(Integer.to_string(&1)))
    MachineGrant.report_demand(state, issues)

    assert :ok = Share.acquire(issue("9"), state)
    parent = self()

    next =
      Selection.start_with_grant(state, issue("10"), [], fn ->
        send(parent, :started)
        state
      end)

    refute_received :started
    assert next.dispatch_declines["10"] == :queue_share_yielded
    assert :ok = Share.acquire(issue("1"), state)
  end

  test "a full share broker reports its own limit instead of a fairness yield" do
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil, clock: fn -> 0 end})
    Hints.publish_sets(snapshot(1, 1))
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1}
    Share.report(state, [issue("1")])
    assert :ok = Share.acquire(issue("1"), state)
    next = Selection.start_with_grant(state, issue("9"), [], fn -> flunk("full broker started a worker") end)
    assert next.dispatch_declines["9"] == :queue_share_full
    assert {:ok, {:fleet, "Build queue", "A queue slot frees"}} = WaitingDispatch.classify(next.dispatch_declines["9"])
    assert Jason.decode!(Jason.encode!(%{reason: next.dispatch_declines["9"]})) == %{"reason" => "queue_share_full"}
  end

  test "sets share the slots actually available on a smaller shared machine" do
    settings = Config.settings!()
    if is_nil(Process.whereis(Aiur.ProjectRegistry)), do: start_supervised!({Registry, keys: :unique, name: Aiur.ProjectRegistry})
    project = %Project{id: "o/share", repo: "o/share", config_path: "/tmp/none", state_root: "/tmp/none"}
    Context.put(project)
    on_exit(fn -> Table.drop(project.id) end)
    start_supervised!({Capacity, ceiling: 2, projects: %{project.id => nil}, clock: fn -> 0 end})
    name = Project.name(Share)
    start_supervised!(%{id: Share, start: {Capacity, :start_link, [[name: name, private_table: true, projects: %{}, ceiling: nil, clock: fn -> 0 end]]}})
    Hints.publish_sets(snapshot(1, 1))
    Process.put({SettingsSnapshot, :settings}, {project.id, {:ok, settings}})
    state = %State{max_concurrent_agents: 8, effective_concurrent_agents: 8}
    Share.report(state, [issue("1"), issue("2"), issue("9"), issue("10")])
    assert :ok = Share.acquire(issue("1"), state)
    assert :ok = Capacity.acquire(project.id, "1")
    running = %{"1" => %{issue: issue("1"), pid: self()}}
    state = %{state | running: running}
    :ok = Share.sync(state)
    assert {:error, :queue_share_yielded} = Share.acquire(issue("2"), state)
    assert :ok = Share.acquire(issue("9"), state)
  end

  test "unused shares flow to ready work and service time rotates one-slot grants" do
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil, clock: fn -> :atomics.get(clock, 1) end})
    Hints.publish_sets(snapshot(1, 1))
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1}
    a = issue("1")
    b = issue("9")
    Share.report(state, [a])
    assert :ok = Share.acquire(a, state)
    :atomics.put(clock, 1, 100)
    Share.sync(state)
    Share.report(state, [a, b])
    assert :ok = Share.acquire(a, state)
    :atomics.put(clock, 1, 200)
    Share.sync(state)
    assert {:error, :queue_share_yielded} = Share.acquire(a, state)
    assert :ok = Share.acquire(b, state)
  end

  test "a failed start returns its tentative queue grant" do
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil, clock: fn -> 0 end})
    Hints.publish_sets(snapshot(1, 1))
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1}
    Share.report(state, [issue("1"), issue("2")])
    assert ^state = Selection.start_with_grant(state, issue("1"), [], fn -> state end)
    assert :ok = Share.acquire(issue("2"), state)
  end

  test "an orphaned set member competes as unqueued work" do
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil, clock: fn -> 0 end})
    hints = snapshot(1, 1)
    Hints.publish_sets(put_in(hints, [:members, "9", :set_id], "missing"))
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1}
    Share.report(state, [issue("1")])
    assert {:error, :queue_share_yielded} = Share.acquire(issue("9"), state)
  end

  test "repeated share waits do not trigger selection failure cooldown" do
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil, clock: fn -> 0 end})
    Hints.publish_sets(snapshot(1, 1))
    waiting = issue("9")
    state = %State{snapshot_key: self(), max_concurrent_agents: 1, effective_concurrent_agents: 1, last_polled_issues: %{waiting.id => waiting}}
    Share.report(state, [issue("1")])

    final =
      Enum.reduce(1..4, state, fn _, current ->
        pending =
          Selection.choose(current, [waiting],
            issue_fetcher: fn [_] -> {:ok, [waiting]} end,
            blocked_by_hydrator: fn issue -> {:ok, issue} end,
            runner: fn _, _, _ -> flunk("share wait started a worker") end
          )

        drain(pending)
      end)

    assert final.dispatch_declines[waiting.id] == :queue_share_yielded
    refute Map.has_key?(final.dispatch_selection_failures, waiting.id)
    refute Selection.cooling_down?(final, waiting)
  end

  defp drain(state) do
    case Map.keys(state.tracker_tasks) do
      [] ->
        state

      [ref | _] ->
        assert_receive {^ref, result}, 1_000
        {:handled, next} = TrackerTasks.result(state, ref, result)
        drain(next)
    end
  end

  test "a stale long-poll set cannot reserve an idle slot" do
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil, clock: fn -> :atomics.get(clock, 1) end})
    Hints.publish_sets(snapshot(1, 1))
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1, effective_poll_interval_ms: 10_800_000}
    Share.report(state, [issue("1")])
    assert {:error, :queue_share_yielded} = Share.acquire(issue("9"), state)
    :atomics.put(clock, 1, 7_200_001)
    assert :ok = Share.acquire(issue("9"), state)
  end

  test "main fixers retain their existing priority over ordinary share admission" do
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil, clock: fn -> 0 end})
    Hints.publish_sets(snapshot(1, 1))
    settings = Config.settings!()
    settings = put_in(settings.merge_policy.main_watch.on_red, "dispatch_fixer")
    Process.put({SettingsSnapshot, :settings}, {Context.current_id(), {:ok, settings}})
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1}
    Share.report(state, [issue("1")])
    assert {:error, :queue_share_yielded} = Share.acquire(issue("9"), state)
    assert :ok = Share.acquire(%{issue("9") | labels: ["main-fix"]}, state)
  end

  test "a released paused worker waits for its set's share before resuming" do
    start_supervised!({Capacity, name: Share, private_table: true, projects: %{}, ceiling: nil, clock: fn -> 0 end})
    Hints.publish_sets(snapshot(1, 1))
    paused = %{issue: issue("9"), control: %{status: :paused}, paused_at: DateTime.add(DateTime.utc_now(), -3_601, :second)}
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1, running: %{"9" => paused}}
    Share.report(state, [issue("1")])
    assert {{:error, :queue_share_yielded}, ^state} = QueuedResumes.resume_with_grant(state, paused, fn -> flunk("resume bypassed queue admission") end)
  end
end
