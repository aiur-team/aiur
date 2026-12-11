defmodule Aiur.Orchestrator.MachineGrantWiringTest do
  # Drives the real launch and tick paths, so deleting the MachineGrant wiring in either fails here.
  use Aiur.TestSupport, async: false

  alias Aiur.Gateway.Capacity
  alias Aiur.Issue
  alias Aiur.Orchestrator.{Dispatcher, DispatchPolicy, Lifecycle, MachineGrant, State}
  alias Aiur.Project
  alias Aiur.Project.Context

  defp project(id), do: %Project{id: id, repo: id, config_path: "/tmp/none", state_root: "/tmp/none"}

  test "a launch refused by a full machine starts no worker and claims nothing" do
    start_supervised!({Capacity, ceiling: 1, projects: %{"o/a" => nil, "o/b" => nil}})
    assert Capacity.acquire("o/b", 1) == :ok
    Context.put(project("o/a"))
    parent = self()
    issue = %Aiur.Issue{id: "7", identifier: "7", title: "t", state: "todo", selected_backend: "codex"}
    state = %State{max_concurrent_agents: 4, effective_concurrent_agents: 4}

    next = Dispatcher.do_dispatch_issue(state, issue, nil, nil, runner: fn _, _, _ -> send(parent, :runner_started) end, rework_head_sha: nil)

    refute_receive :runner_started, 200
    assert next.running == %{}
    assert {next.claimed, next.retry_attempts} == {state.claimed, state.retry_attempts}
  end

  test "handle_tick releases the slot of a holder that is no longer running" do
    start_supervised!({Capacity, ceiling: 2, projects: %{"o/a" => nil}})
    Context.put(project("o/a"))
    assert Capacity.acquire("o/a", "gone") == :ok
    assert %{held: 1} = Capacity.snapshot()

    assert {:noreply, _} = Lifecycle.handle_tick(%State{})

    assert %{held: 0} = Capacity.snapshot()
  end

  test "report_demand counts A's ready work while B fills the machine, so A gets the next freed slot" do
    start_supervised!({Capacity, ceiling: 1, projects: %{"o/a" => nil, "o/b" => nil}, priorities: %{"o/a" => 1, "o/b" => 2}})
    holder = self()

    {:ok, b} =
      Task.start_link(fn ->
        send(holder, {:b, Capacity.acquire("o/b", 1)})
        receive do: (:release -> :ok)
      end)

    assert_receive {:b, :ok}, 1_000
    Context.put(project("o/a"))
    state = %State{max_concurrent_agents: 4, effective_concurrent_agents: 4}
    issue = %Aiur.Issue{id: "7", identifier: "7", title: "t", state: "todo", selected_backend: "codex"}

    assert ^state = MachineGrant.report_demand(state, [issue])

    # B's slot frees; B asks again and must yield to A's reported demand.
    assert Capacity.sync("o/b", []) == :ok
    assert Capacity.acquire("o/b", 2) == {:error, :yielded}
    send(b, :release)
  end

  test "a lower-priority feature cannot veto the chosen todo in the same project" do
    start_supervised!({Capacity, ceiling: 1, projects: %{"o/a" => nil, "o/b" => nil}, priorities: %{"o/a" => 1, "o/b" => 2}})
    assert Capacity.acquire("o/b", "busy") == :ok
    Context.put(project("o/a"))

    urgent = %Issue{id: "7", identifier: "7", title: "Urgent", state: "todo", priority: 1}
    feature = %Issue{id: "8", identifier: "8", title: "Feature", state: "todo", labels: ["feature:example"]}
    issues = [feature, urgent]
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1}
    MachineGrant.report_demand(state, issues)
    assert Capacity.sync("o/b", []) == :ok
    assert Capacity.acquire("o/b", "next") == {:error, :yielded}

    final =
      Dispatcher.choose_issues(state, issues,
        issue_fetcher: fn [id] -> {:ok, [Enum.find(issues, &(&1.id == id))]} end,
        blocked_by_hydrator: &{:ok, &1},
        todo_dispatch_tracker: Aiur.Memory.Tracker,
        runner: fn _, _, _ -> :ok end
      )

    assert [%{pid: pid, ref: ref}] = Map.values(final.running)
    assert Map.has_key?(final.running, urgent.id)
    receive_barrier({:DOWN, ^ref, :process, ^pid, _reason})
  end

  test "feature/1 takes the first sorted valid feature label, else :none" do
    labels = &%Aiur.Issue{id: "1", identifier: "1", labels: &1}
    assert MachineGrant.feature(labels.(["agent:todo", "feature:b", "feature:a"])) == "a"
    assert MachineGrant.feature(labels.(["feature:Bad Slug"])) == :none
    assert MachineGrant.feature(labels.(["agent:todo"])) == :none
  end

  test "the project workflow weight changes broker grants" do
    settings = Aiur.Config.settings!()
    settings = put_in(settings.build_queue.project_effort_weight, 7)
    start_supervised!({Capacity, ceiling: 8, projects: %{"o/a" => nil, "o/b" => nil}, clock: fn -> 0 end})
    Context.put(project("o/a"))
    Process.put({Aiur.Config.SettingsSnapshot, :settings}, {"o/a", {:ok, settings}})
    state = %State{max_concurrent_agents: 8, effective_concurrent_agents: 8}
    issues = for id <- 1..8, do: %Issue{id: Integer.to_string(id), identifier: Integer.to_string(id), title: "ready", state: "todo", selected_backend: "codex"}

    MachineGrant.report_demand(state, issues)
    Capacity.report_demand("o/b", 8)
    assert :ok = Capacity.acquire("o/b", 1)
    assert {:error, :yielded} = Capacity.acquire("o/b", 2)
  end

  test "a local full limit does not erase service while ready work remains" do
    settings = Aiur.Config.settings!()
    occupied = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1, tracker_tasks: %{make_ref() => %{key: {:rework_claim, "held"}}}}
    assert_backlogged_service(settings, occupied)
  end

  test "a full worker does not erase service while ready work remains" do
    settings = Aiur.Config.settings!()
    settings = %{settings | worker: %{settings.worker | ssh_hosts: ["host"], max_concurrent_agents_per_host: 1}}
    occupied = %State{max_concurrent_agents: 2, effective_concurrent_agents: 2, running: %{"held" => %{worker_host: "host"}}}
    assert_backlogged_service(settings, occupied, :worker_capacity)
  end

  defp assert_backlogged_service(settings, occupied, decline \\ nil) do
    settings = put_in(settings.build_queue.project_effort_weight, 7)
    clock = :atomics.new(1, signed: true)
    priorities = %{"o/a" => 1, "o/b" => 0}
    start_supervised!({Capacity, ceiling: 2, projects: %{"o/a" => nil, "o/b" => nil}, priorities: priorities, clock: fn -> :atomics.get(clock, 1) end})
    Context.put(project("o/a"))
    Process.put({Aiur.Config.SettingsSnapshot, :settings}, {"o/a", {:ok, settings}})
    issue = %Issue{id: "7", identifier: "7", title: "ready", state: "todo", selected_backend: "codex"}
    Capacity.report_demand("o/a", 1, [], 7)
    Capacity.report_demand("o/b", 1, [], 3)
    assert :ok = Capacity.acquire("o/b", 1)
    :atomics.put(clock, 1, 75)
    assert :ok = Capacity.acquire("o/a", 2)

    :atomics.put(clock, 1, 105)
    if decline, do: assert({:skip, ^decline} = DispatchPolicy.dispatch_candidate_decision(issue, occupied))
    MachineGrant.report_demand(occupied, [issue])
    Capacity.report_demand("o/b", 0, [], 3, true)
    Capacity.sync("o/b", [])
    MachineGrant.report_demand(%State{max_concurrent_agents: 2, effective_concurrent_agents: 2}, [issue])
    Capacity.report_demand("o/b", 1, [], 3)
    assert :ok = Capacity.acquire("o/a", 3)
  end

  test "demand stays fresh across the configured dispatch cadence" do
    assert_cadence(120_000)
  end

  test "a poll interval over two hours competes only while demand is fresh" do
    settings = Aiur.Config.settings!()
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, ceiling: 2, projects: %{"o/a" => nil, "o/b" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    Context.put(project("o/a"))
    Process.put({Aiur.Config.SettingsSnapshot, :settings}, {"o/a", {:ok, settings}})
    state = %State{max_concurrent_agents: 2, effective_concurrent_agents: 2, effective_poll_interval_ms: 10_800_000}
    issue = %Issue{id: "7", identifier: "7", title: "ready", state: "todo", selected_backend: "codex"}
    MachineGrant.report_demand(state, [issue])

    :atomics.put(clock, 1, 7_200_000)
    Capacity.report_demand("o/b", 2)
    assert :ok = Capacity.acquire("o/b", 1)
    assert {:error, :yielded} = Capacity.acquire("o/b", 2)
    :atomics.put(clock, 1, 7_200_001)
    assert :ok = Capacity.acquire("o/b", 2)
  end

  defp assert_cadence(interval) do
    settings = Aiur.Config.settings!()
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, ceiling: 1, projects: %{"o/a" => nil, "o/b" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1, effective_poll_interval_ms: interval}
    issue = %Issue{id: "7", identifier: "7", title: "ready", state: "todo", selected_backend: "codex"}

    for id <- ["o/a", "o/b"] do
      Context.put(project(id))
      Process.put({Aiur.Config.SettingsSnapshot, :settings}, {id, {:ok, settings}})
      MachineGrant.report_demand(state, [issue])
    end

    assert :ok = Capacity.acquire("o/a", 1)
    :atomics.put(clock, 1, interval + 1)
    Capacity.sync("o/a", [])

    for id <- ["o/a", "o/b"] do
      Context.put(project(id))
      Process.put({Aiur.Config.SettingsSnapshot, :settings}, {id, {:ok, settings}})
      MachineGrant.report_demand(state, [issue])
    end

    assert {:error, :yielded} = Capacity.acquire("o/a", 2)
    assert :ok = Capacity.acquire("o/b", 3)
  end
end
