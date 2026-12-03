defmodule Aiur.Orchestrator.MergedTicketPrefixTest do
  use Aiur.TestSupport

  alias Aiur.{Instance, Issue, RecentMerge}
  alias Aiur.Orchestrator.{CommentWake, MergedTicketReconciler, State}

  defmodule Tracker do
    def update_issue_state(id, target, _opts) do
      send(self(), {:write, id, target})
      :ok
    end
  end

  setup do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo", tracker_label_prefix: "pc")
    :ok
  end

  test "merged PR writes skip a closed foreign ticket and still complete a ticket with a local state" do
    parent = self()
    :ok = Aiur.AgentPubSub.subscribe_agent("42")

    for {labels, write?} <- [{["nuc:ci-wait", "pc:body-fix"], false}, {["pc:ci-wait", "nuc:ci-wait"], true}] do
      issue = %Issue{id: "42", identifier: "42", state: "Closed", labels: labels}

      CommentWake.mark_pr_merged_issue_done(%State{}, "42",
        target_state: "done",
        pr_body: "Closes #42",
        fetch_issue_states_fun: fn ["42"] -> {:ok, [issue]} end,
        tracker: Tracker,
        merger_allowed_fun: fn _ -> write? end,
        merged_by_login: "test-merger",
        emit_alert_fun: fn topic, _ -> send(parent, {:merge_alert, topic}) end
      )

      if write?, do: assert_received({:write, "42", "done"}), else: refute_received({:write, _, _})
      refute_received {:merge_alert, _}
      refute_received {:alert, %{name: "ticket.42.agent.attention.merge_terminal_write_failed"}}
    end
  end

  test "poll reconciliation skips a foreign issue quietly before and after GitHub closes it" do
    path = Workflow.workflow_file_path()
    write_workflow_file_atomic!(path, File.read!(path) <> "\ninstance:\n  ignore:\n    label_prefixes: [nuc]\n")
    :ok = Aiur.WorkflowStore.force_reload()

    now = DateTime.utc_now()
    issue = %Issue{id: "42", identifier: "42", state: "ci-wait", labels: ["nuc:ci-wait"]}
    closed = %{issue | state: "Closed", state_labels: []}

    merge = %RecentMerge{
      id: "owner/repo#90",
      number: 90,
      ticket_id: "42",
      repository: "owner/repo",
      url: "https://github.com/owner/repo/pull/90",
      observation_source: :github_events,
      backfilled?: false,
      live_observed?: true,
      first_observed_at: now,
      last_observed_at: now,
      content_hash: "hash",
      summary: "Closes #42",
      merged_at: now,
      merged_by: "test-merger"
    }

    opts = [
      recent_merges_fun: fn -> [merge] end,
      now_fun: fn -> now end,
      fetch_issue_states_fun: fn ["42"], cache -> {:ok, [closed], cache} end,
      repair_outcome_gate_issue_fun: fn _ -> false end,
      open_pull_requests_fun: fn _ -> {:ok, []} end,
      update_issue_state_fun: fn _, _, _ -> flunk("foreign merge wrote a ticket state") end,
      emit_alert_fun: fn _, _ -> flunk("foreign merge raised an attention") end
    ]

    assert Instance.foreign?(issue, issue.labels)
    before = Instance.ignored_count()

    assert {%State{}, [^issue]} = MergedTicketReconciler.reconcile(%State{}, [issue], opts)
    assert {%State{merged_ticket_reconciliations: completed}, []} = MergedTicketReconciler.reconcile(%State{}, [], opts)
    assert MapSet.size(completed) == 0
    assert Instance.ignored_count() == before
  end
end
