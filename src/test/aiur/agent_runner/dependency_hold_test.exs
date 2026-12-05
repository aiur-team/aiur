defmodule Aiur.AgentRunner.DependencyHoldTest do
  # open-games #632 (blocked_by #635, open) kept a live worker after a rework,
  # and the rework reason and a later message each started turns there. A fresh
  # dispatch would have waited for #635; a worker that never exits must wait too.
  use Aiur.TestSupport

  alias Aiur.AgentRunner.{DependencyHold, QueueDrain, TurnCompletion, TurnLoop}
  alias Aiur.Issue
  alias Aiur.Orchestrator.DispatchPolicy

  defmodule ClaimRecorder do
    use GenServer

    def start_link(report), do: GenServer.start_link(__MODULE__, report)

    @impl true
    def init(report), do: {:ok, report}

    @impl true
    def handle_call(request, _from, report) do
      send(report, {:claimed, request})
      {:reply, :empty, report}
    end
  end

  setup do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_active_states: ["todo", "in-progress", "rework"])
    :ok
  end

  @open_blocker %{id: "635", identifier: "635", state: "todo"}
  @closed_blocker %{id: "635", identifier: "635", state: "closed"}

  defp issue(state), do: %Issue{id: "632", identifier: "632", title: "t", state: state, state_labels: [state], labels: ["agent:#{state}"], blocked_by: []}

  defp opts(blocker, current_state) do
    [
      blocked_by_hydrator: fn issue -> {:ok, %{issue | blocked_by: [blocker]}} end,
      issue_state_fetcher: fn ["632"] -> {:ok, [issue(current_state)]} end
    ]
  end

  test "a rework or todo ticket with an open blocker is held, read from its current state" do
    # The runner still holds human-review; the CI lifecycle has since written rework.
    assert DependencyHold.held?(issue("human-review"), opts(@open_blocker, "rework"))
    assert DependencyHold.held?(issue("todo"), opts(@open_blocker, "todo"))
  end

  test "a closed blocker, a state dispatch never holds, or an unreadable list does not hold" do
    refute DependencyHold.held?(issue("rework"), opts(@closed_blocker, "rework"))
    refute DependencyHold.held?(issue("human-review"), opts(@open_blocker, "human-review"))
    refute DependencyHold.held?(issue("rework"), blocked_by_hydrator: fn _ -> {:error, :github_budget_hold} end)
  end

  test "the turn loop ends the run instead of continuing a held rework" do
    fetcher = fn ["632"] -> {:ok, [issue("rework")]} end

    assert {:done, %Issue{state: "rework"}} = TurnLoop.continue_with_issue?(issue("rework"), fetcher, opts(@open_blocker, "rework"))
    assert {:continue, %Issue{}} = TurnLoop.continue_with_issue?(issue("rework"), fetcher, opts(@closed_blocker, "rework"))
  end

  test "a claimed rework in progress ends before continuing while its native blocker is open" do
    fetcher = fn ["632"] -> {:ok, [issue("in-progress")]} end

    assert {:done, %Issue{state: "in-progress"}} = TurnLoop.continue_with_issue?(issue("rework"), fetcher, opts(@open_blocker, "in-progress"))
    assert {:continue, %Issue{state: "in-progress"}} = TurnLoop.continue_with_issue?(issue("rework"), fetcher, opts(@closed_blocker, "in-progress"))
  end

  test "a declared Command stops the turn loop until the dispatch gate clears it" do
    ticket = issue("in-progress")
    fetcher = fn ["632"] -> {:ok, [ticket]} end
    blocked = MapSet.new([Aiur.Commands.decision_ticket_key(ticket)])
    blocked_opts = Keyword.put(opts(@closed_blocker, "in-progress"), :blocked_ticket_ids_fun, fn -> {:ok, blocked} end)

    assert {:done, ^ticket} = TurnLoop.continue_with_issue?(ticket, fetcher, blocked_opts)
    assert DispatchPolicy.blocked_on_decision?(ticket, blocked)

    cleared = MapSet.new()
    cleared_opts = Keyword.put(blocked_opts, :blocked_ticket_ids_fun, fn -> {:ok, cleared} end)
    assert {:continue, ^ticket} = TurnLoop.continue_with_issue?(ticket, fetcher, cleared_opts)
    refute DispatchPolicy.blocked_on_decision?(ticket, cleared)
  end

  test "an open blocker observed at the no-op bound leaves rework eligible for automatic dispatch" do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "memory", tracker_active_states: ["todo", "in-progress", "rework"])
    Aiur.WorkflowStore.force_reload()
    Process.put(:memory_tracker_recipient, self())
    ticket = issue("rework")
    Application.put_env(:aiur, :memory_tracker_issues, [ticket])

    context = %{
      workspace: nil,
      worker_host: nil,
      turn_number: 5,
      max_turns: nil,
      opts: [
        blocked_by_hydrator: fn issue -> {:ok, %{issue | blocked_by: [@open_blocker]}} end,
        issue_state_fetcher: fn _ -> {:error, :tracker_unavailable} end,
        open_pr_fetcher: fn _ -> {:ok, nil} end
      ]
    }

    assert {:completed, ^ticket} = TurnCompletion.stop_on_noop_bound(context, ticket, %{consecutive_noops: 3}, %{workspace: {:unavailable, :test}}, 3)
    assert {:ok, [^ticket]} = Aiur.Tracker.fetch_issue_states_by_ids([ticket.id])
    refute_received {:memory_tracker_state_update, _, _}
  end

  test "a parked worker woken by queued input leaves it queued while held" do
    {:ok, orchestrator} = ClaimRecorder.start_link(self())
    send(self(), {:agent_queue_updated, "632", 447})

    assert :ok = QueueDrain.wait_for_operator_message(%{}, issue("human-review"), nil, orchestrator, nil, opts(@open_blocker, "rework"))
    refute_received {:claimed, _}
  end

  test "an unblocked parked worker still claims the queued input" do
    {:ok, orchestrator} = ClaimRecorder.start_link(self())
    send(self(), {:agent_queue_updated, "632", 447, true})
    send(self(), :noop_park_timeout)

    assert :ok = QueueDrain.wait_for_operator_message(%{}, issue("rework"), nil, orchestrator, nil, opts(@closed_blocker, "rework"))
    assert_received {:claimed, _}
  end
end
