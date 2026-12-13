defmodule Aiur.Orchestrator.Dispatcher.OverlapAdmissionTest do
  use Aiur.TestSupport

  alias Aiur.AgentRunner.OverlapPrompt
  alias Aiur.Orchestrator.{Dispatcher, DispatchPolicy, State, TrackerTasks}
  alias Aiur.OverlapReviewer.{Live, LiveIndex}
  alias Aiur.Project.Table

  test "a busy hot file holds the overlapping ticket while another can use the slot" do
    path = Workflow.workflow_file_path()
    config = File.read!(path) |> String.replace("agent:\n", "agent:\n  overlap_hot_paths: [\"src/catalogue/**\"]\n", global: false)
    write_workflow_file_atomic!(path, config)
    :ok = Aiur.WorkflowStore.force_reload()

    a = issue("1", "No predicted path")
    b = issue("2", "Change src/catalogue/card.tsx")
    c = issue("3", "Change src/other/card.tsx")
    d = issue("4", "Also change src/catalogue/card.tsx")
    now = System.system_time(:millisecond)

    row = %{
      repo: "team/core",
      branch: "aiur/1",
      head: "abc",
      pr: 10,
      tickets: [1],
      running: [1],
      title_terms: [],
      planned_paths: [],
      paths: ["src/catalogue/card.tsx"],
      paths_complete: true,
      observed_at: now
    }

    table = Table.new(OverlapPrompt, [:protected, :set])
    read = fn cache, _ -> {[row], [], %{}, cache, [a, b, c, d]} end
    Live.tick(%{table: table, read: read, cache: %{}, notices: MapSet.new(), commands: MapSet.new(), delivery: []})

    running = %{"1" => %{issue: a}}
    state = %State{running: running, snapshot_key: self(), max_concurrent_agents: 4, effective_concurrent_agents: 4}
    active = MapSet.new(["todo"])
    terminal = MapSet.new(["done"])
    decision = fn issue, state -> DispatchPolicy.dispatch_candidate_decision(issue, state, active, terminal, MapSet.new()) end

    assert decision.(b, state) == {:skip, :overlap_hot_path}
    assert decision.(c, state) == :dispatch
    assert decision.(b, %{state | running: %{}}) == :dispatch
    assert decision.(d, %{state | running: %{"2" => %{issue: b}}}) == {:skip, :overlap_hot_path}
    assert decision.(%{b | description: "Changed src/other/new.tsx"}, state) == {:skip, :overlap_unavailable}

    parent = self()

    pending =
      Dispatcher.choose_issues(state, [b, c],
        issue_fetcher: fn ["3"] -> {:ok, [c]} end,
        blocked_by_hydrator: fn issue -> {:ok, issue} end,
        runner: fn issue, _, _ ->
          send(parent, {:started, issue.id})
          :ok
        end,
        todo_dispatch_tracker: Aiur.Memory.Tracker
      )

    [{ref, _}] = Map.to_list(pending.tracker_tasks)
    receive_barrier({^ref, result})
    assert {:handled, selected} = TrackerTasks.result(pending, ref, result)
    assert Map.has_key?(selected.running, "3")
    refute Map.has_key?(selected.running, "2")
    receive_barrier({:started, "3"})
    %{ref: runner_ref, pid: runner_pid} = selected.running["3"]
    receive_barrier({:DOWN, ^runner_ref, :process, ^runner_pid, _})

    waiting =
      Dispatcher.do_dispatch_issue(%{state | running: %{}}, b, nil, nil,
        async_ownership?: true,
        blocked_by_hydrator: fn issue -> {:ok, issue} end,
        lease_claim_fun: fn _ ->
          send(parent, {:lease_waiting, self()})
          receive do: (:continue -> :disabled)
        end,
        runner: fn issue, _, _ -> send(parent, {:started, issue.id}) end
      )

    receive_barrier({:lease_waiting, lease_worker})
    send(lease_worker, :continue)
    [{lease_ref, _}] = Map.to_list(waiting.tracker_tasks)
    receive_barrier({^lease_ref, lease_result})
    assert {:handled, fenced} = TrackerTasks.result(%{waiting | running: running}, lease_ref, lease_result)
    assert fenced.dispatch_declines["2"] == :overlap_hot_path
    refute Map.has_key?(fenced.running, "2")
    refute_received {:started, "2"}

    incomplete_read = fn cache, _ -> {[%{row | paths_complete: false}], [], %{}, cache, [a, b, c, d]} end
    Live.tick(%{table: table, read: incomplete_read, cache: %{}, notices: MapSet.new(), commands: MapSet.new(), delivery: []})
    assert decision.(c, state) == {:skip, :overlap_unavailable}

    peer = Map.put(row, :components, [])
    input = %{repo: "team/core", hot_paths: ["src/catalogue/**"], issues: Enum.flat_map([a, b, c, d], &LiveIndex.admission_issue/1)}
    assert {:ok, %{"admission" => peer_decisions}} = LiveIndex.match([], [peer], [], now, input)
    :ets.insert(table, {:snapshot, %{admission: peer_decisions, hot_paths: input.hot_paths, observed_at: now}})
    assert decision.(b, %{state | running: %{}}) == {:skip, :overlap_hot_path}
    assert decision.(c, %{state | running: %{}}) == :dispatch
  end

  test "predicts root files listed by ticket intake" do
    assert [%{paths: ["Dockerfile", "mix.exs"]}] =
             LiveIndex.admission_issue(issue("5", "## Planned paths\n\n- `Dockerfile`\n- `mix.exs`"))
  end

  defp issue(id, body), do: %Issue{id: id, identifier: id, title: "Ticket #{id}", description: body, state: "todo"}
end
