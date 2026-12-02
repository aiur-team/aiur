defmodule Aiur.Orchestrator.Dispatcher.QueuedTicketsTest do
  use Aiur.DispatcherTestSupport

  alias Aiur.GitHub.DispatchAuthorization.TestFixtures
  alias Aiur.GitHub.Issues
  alias Aiur.Issue
  alias Aiur.Orchestrator.{Calls, SnapshotStore}

  defmodule ClaimTracker do
    def update_issue_state(_id, "in-progress", _opts), do: :ok
  end

  setup do
    restore_workflow_file_after_test()

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo",
      tracker_label_prefix: "sym",
      tracker_active_states: ["todo", "in-progress"]
    )

    :ok
  end

  test "a queued ticket missing from the listing stays visible and takes the next slot in priority order" do
    urgent = ticket("101", 1)
    routine = ticket("100", 2)
    running = %{"99" => Aiur.OrchestratorStatusSupport.running_entry("99", "99", :working)}
    state = queue(%State{max_concurrent_agents: 1, effective_concurrent_agents: 1, running: running}, "101")
    fetch = fn "101" -> {:ok, urgent} end

    assert {:ok, first, occupied} = poll(state, [routine], fetch)
    assert Enum.map(first, & &1.id) == ["100", "101"]
    occupied = %{occupied | last_polled_issues: Map.new(first, &{&1.id, &1})}

    assert %{queued_ticket_checks: [%{identifier: "101", observation: :missing_from_listing}]} =
             occupied |> StatusReport.snapshot_input() |> StatusReport.snapshot_payload()

    # The listing still omits #101 on a later poll, beyond the old cadence hint's window.
    assert Slots.available_slots(occupied) == 0
    assert {:ok, candidates, available} = poll(%{occupied | running: %{}, poll_cycles_completed: 3}, [routine], fetch)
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

  test "a lookup hold stays visible and doesn't discard the ordinary listing" do
    routine = ticket("100", 2)
    state = queue(%State{}, "101")

    assert {:ok, [^routine], held} = poll(state, [routine], fn "101" -> {:error, :timeout} end)

    assert %{queued_ticket_checks: [%{identifier: "101", observation: :issue_lookup_unavailable, reason: "issue lookup unavailable"}]} =
             held |> StatusReport.snapshot_input() |> StatusReport.snapshot_payload()

    urgent = ticket("101", 1)
    assert {:ok, [^routine, ^urgent], _} = poll(held, [routine], fn "101" -> {:ok, urgent} end)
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

  test "a pull request returned by the issue endpoint cannot supplement the candidate listing" do
    state = queue(%State{}, "101")

    request = fn
      %{caller: "dispatch_queued_issue", url: url} ->
        assert String.ends_with?(url, "/issues/101")
        {:ok, %{status: 200, headers: [], body: %{"number" => 101, "title" => "Pull request", "pull_request" => %{}, "labels" => [%{"name" => "sym:todo"}]}}}

      %{github_intent: :label_applier} ->
        event = TestFixtures.labeled_event(1, "sym:todo", "outsider", DateTime.to_iso8601(DateTime.utc_now()))
        {:ok, %{status: 200, headers: [], body: [event]}}
    end

    assert {:ok, [], held} = poll(state, [], &Issues.fetch_queued_candidate(&1, request_fun: request, token: "test-token"))
    assert %{queued_ticket_checks: [%{identifier: "101", observation: :issue_not_found}]} = StatusReport.snapshot_payload(held)
  end

  defp queue(state, number) do
    {:reply, _receipt, queued} = Calls.handle_call({:note_queued_demand, [number]}, self(), %{state | poll_check_in_progress: true})
    queued
  end

  defp poll(state, listed, fetch) do
    Dispatcher.fetch_candidate_issues(state, fetch_fun: &{:ok, listed, &1}, fetch_queued_fun: fetch)
  end

  defp ticket(number, priority) do
    %Issue{id: number, identifier: number, title: "Ticket #{number}", state: "todo", priority: priority, state_labels: ["todo"], labels: ["sym:todo"]}
  end
end
