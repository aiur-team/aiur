defmodule Aiur.Orchestrator.Dispatcher.QueuedTicketsTest do
  use Aiur.DispatcherTestSupport

  alias Aiur.GitHub.DispatchAuthorization.TestFixtures
  alias Aiur.Issue
  alias Aiur.Orchestrator.{Calls, SnapshotStore}
  alias Aiur.Orchestrator.Dispatcher.QueuedTickets

  defmodule ClaimTracker do
    def update_issue_state(_id, "in-progress", _opts), do: :ok
  end

  setup do
    restore_workflow_file_after_test()

    write_workflow_file_atomic!(
      Workflow.workflow_file_path(),
      """
      tracker:
        kind: github
        active_states: [todo, in-progress]
        github:
          repo: owner/repo
          label_prefix: sym
          allowed_users: [trusted-reviewer]
      """
    )

    :ok = Aiur.WorkflowStore.force_reload()
    :ok
  end

  test "an unqueued GraphQL todo omitted by REST takes the next slot in priority order" do
    routine = ticket("100", 2)
    running = %{"99" => Aiur.OrchestratorStatusSupport.running_entry("99", "99", :working)}
    state = %State{max_concurrent_agents: 1, effective_concurrent_agents: 1, running: running}
    :ok = Exchange.subscribe("system.github.todo_listing_disagreement")
    fetch = graph_request([100, 101])

    assert {:ok, candidates, occupied} = poll(state, [routine], fetch)
    assert Enum.map(candidates, & &1.id) |> Enum.sort() == ["100", "101"]
    assert %Issue{priority: 1, dispatch_authorized?: true} = Enum.find(candidates, &(&1.id == "101"))
    assert occupied.todo_listing_disagreement == {"owner", "repo"}
    assert_received {:event, %{"topic" => "system.github.todo_listing_disagreement"}}

    occupied = queue(occupied, "101")
    assert {:ok, first, occupied} = poll(occupied, [routine], fetch)
    occupied = %{occupied | last_polled_issues: Map.new(first, &{&1.id, &1})}

    assert %{queued_ticket_checks: [%{identifier: "101", repository: "owner/repo", observation: :missing_from_listing}]} =
             occupied |> StatusReport.snapshot_input() |> StatusReport.snapshot_payload()

    assert Slots.available_slots(occupied) == 0
    assert {:ok, candidates, available} = poll(%{occupied | running: %{}, poll_cycles_completed: 3}, [routine], fetch)
    refute_received {:event, %{"topic" => "system.github.todo_listing_disagreement"}}
    parent = self()

    next =
      Dispatcher.maybe_choose(available, candidates,
        issue_fetcher: fn [id] -> {:ok, Enum.filter(candidates, &(&1.id == id))} end,
        blocked_by_hydrator: &{:ok, &1},
        todo_dispatch_tracker: ClaimTracker,
        runner: fn issue, _recipient, _opts -> send(parent, {:started, issue.id}) end
      )

    assert_receive {:started, "101"}, 1_000
    assert Map.keys(next.running) == ["101"]
    refute_received {:started, "100"}
  end

  test "a GraphQL outage stays visible alongside the REST candidates" do
    routine = ticket("100", 2)
    state = queue(%State{}, "101")

    assert {:ok, [^routine], held} = poll(state, [routine], fn %{caller: "dispatch_todo_candidates"} -> {:error, :timeout} end)

    assert %{queued_ticket_checks: [%{identifier: "101", observation: :todo_listing_unavailable, reason: "todo listing unavailable"}]} =
             held |> StatusReport.snapshot_input() |> StatusReport.snapshot_payload()

    assert {:ok, [^routine, %Issue{id: "101"}], _} = poll(held, [routine], graph_request([100, 101]))
  end

  test "an expired GraphQL supplement preserves the completed REST candidates and cache" do
    owner = self()
    routine = ticket("100", 2)
    state = queue(%State{}, "101")
    cache = %{pages: %{1 => %{etag: "rest-v1"}}}

    fetch = fn %{caller: "dispatch_todo_candidates"} ->
      send(owner, {:supplement_started, self()})
      receive do: (:release -> graph_page([100, 101], %{"hasNextPage" => false}))
    end

    supplement = state |> start_poll([routine], cache, fetch) |> apply_task_result()
    receive_barrier({:supplement_started, worker})
    on_exit(fn -> Process.exit(worker, :kill) end)
    [{ref, %{key: :dispatch_poll, timer: timer}}] = Map.to_list(supplement.tracker_tasks)
    assert is_reference(timer)

    assert {:noreply, completed} = Aiur.Orchestrator.handle_info({:tracker_task_timeout, ref}, supplement)
    assert completed.tracker_tasks == %{}
    assert_received {:poll_result, {:ok, [^routine], observed}}
    assert observed.candidate_snapshot_fresh?
    assert observed.ci_lifecycle.poll_cache.candidate_list_cache == cache
    assert [%{identifier: "101", observation: :todo_listing_unavailable}] = QueuedTickets.status_rows(observed, [])
  end

  test "a capped GraphQL listing leaves absent explicit checks visible as partial" do
    owner = self()
    routine = ticket("100", 2)
    state = queue(%State{}, "101")

    fetch = fn %{caller: "dispatch_todo_candidates", body: %{"variables" => %{"cursor" => cursor}}} ->
      send(owner, {:listing_page, cursor})

      next =
        case cursor do
          nil -> "second"
          "second" -> "third"
          "third" -> "fourth"
          _ -> flunk("read past the GraphQL todo page cap")
        end

      graph_page([100], %{"hasNextPage" => true, "endCursor" => next})
    end

    assert {:ok, [^routine], held} = poll(state, [routine], fetch)
    assert_received {:listing_page, nil}
    assert_received {:listing_page, "second"}
    assert_received {:listing_page, "third"}
    assert [%{identifier: "101", observation: :todo_listing_partial}] = QueuedTickets.status_rows(held, [])
  end

  test "a failed candidate listing still shows the new queue request beside the retained fleet" do
    orchestrator = self()
    generation = SnapshotStore.begin_generation(orchestrator)
    on_exit(fn -> SnapshotStore.discard(orchestrator) end)
    SnapshotStore.publish(orchestrator, %{running: [%{identifier: "99"}]})

    queue(%State{snapshot_key: orchestrator, snapshot_generation: generation, snapshot_ready?: true, candidate_snapshot_fresh?: false}, "101")

    assert {_, %{running: [%{identifier: "99"}], queued_ticket_checks: [%{identifier: "101", reason: "candidate listing unavailable"}]}, _} =
             SnapshotStore.read(orchestrator, 1_000)
  end

  test "an explicit queue check is keyed by repository and issue number" do
    state = queue(%State{}, "101")
    assert %{{"owner", "repo", "101"} => {_generation, :awaiting_poll}} = state.explicit_queue_checks
    refute Map.has_key?(state.explicit_queue_checks, "101")
  end

  defp graph_request(numbers) do
    fn
      %{caller: "dispatch_todo_candidates", body: %{"variables" => %{"labels" => ["sym:todo"]}}} ->
        graph_page(numbers, %{"hasNextPage" => false, "endCursor" => nil})

      %{github_intent: :label_applier, url: url} ->
        assert String.contains?(url, "/issues/101/timeline")
        event = TestFixtures.labeled_event(1, "sym:todo", "trusted-reviewer", DateTime.to_iso8601(DateTime.utc_now()))
        {:ok, %{status: 200, body: [event]}}
    end
  end

  defp graph_page(numbers, page_info) do
    connection = %{"nodes" => Enum.map(numbers, &graph_issue/1), "pageInfo" => page_info}
    {:ok, %{status: 200, body: %{"data" => %{"repository" => %{"nameWithOwner" => "owner/repo", "issues" => connection}}}}}
  end

  defp graph_issue(number) do
    now = DateTime.to_iso8601(DateTime.utc_now())
    priority = if number == 101, do: "priority:1", else: "priority:2"

    %{
      "__typename" => "Issue",
      "id" => "I_node_#{number}",
      "databaseId" => number,
      "number" => number,
      "state" => "OPEN",
      "title" => "Ticket #{number}",
      "body" => "",
      "url" => "https://github.com/owner/repo/issues/#{number}",
      "createdAt" => now,
      "updatedAt" => now,
      "labels" => %{"nodes" => [%{"name" => "sym:todo"}, %{"name" => priority}], "pageInfo" => %{"hasNextPage" => false}}
    }
  end

  defp queue(state, number) do
    {:reply, _receipt, queued} = Calls.handle_call({:note_queued_demand, [number]}, self(), %{state | poll_check_in_progress: true})
    queued
  end

  defp poll(state, listed, fetch) do
    state |> start_poll(listed, %{}, fetch) |> apply_task_result() |> apply_task_result()
    assert_received {:poll_result, result}
    result
  end

  defp start_poll(state, listed, cache, fetch) do
    owner = self()

    QueuedTickets.start_poll(
      state,
      fn -> {:ok, listed, cache} end,
      fn current, result ->
        send(owner, {:poll_result, QueuedTickets.apply_poll(current, result)})
        current
      end,
      request_fun: fetch,
      token: "test-token"
    )
  end

  defp apply_task_result(state) do
    [{ref, _job}] = Map.to_list(state.tracker_tasks)
    receive_barrier({^ref, result})
    assert {:handled, next} = TrackerTasks.result(state, ref, result)
    next
  end

  defp ticket(number, priority) do
    %Issue{id: number, identifier: number, title: "Ticket #{number}", state: "todo", priority: priority, state_labels: ["todo"], labels: ["sym:todo"]}
  end
end
