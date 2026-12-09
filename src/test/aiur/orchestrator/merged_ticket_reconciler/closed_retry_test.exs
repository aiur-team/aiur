defmodule Aiur.Orchestrator.MergedTicketReconciler.ClosedRetryTest do
  use ExUnit.Case, async: true

  alias Aiur.{Issue, RecentMerge}
  alias Aiur.Orchestrator.{MergedTicketReconciler, State}

  @now ~U[2026-11-30 17:00:00Z]

  test "a quota-held terminal write backs off and repairs the closed ticket on a later poll" do
    merge = %RecentMerge{
      id: "owner/repo#1600",
      ticket_id: "1571",
      number: 1600,
      repository: "owner/repo",
      url: "https://github.com/owner/repo/pull/1600",
      observation_source: :github_events,
      backfilled?: false,
      live_observed?: true,
      first_observed_at: @now,
      last_observed_at: @now,
      content_hash: "hash",
      merged_at: DateTime.add(@now, -60, :second),
      merged_by: "test-merger",
      summary: "Closes #1571"
    }

    issue = %Issue{id: "1571", identifier: "1571", state: "Closed", state_labels: ["human-review"]}
    parent = self()
    live = start_supervised!({Agent, fn -> {issue, true} end})

    reset_at = DateTime.add(@now, 120, :second)

    opts = [
      recent_merges_fun: fn -> [merge] end,
      fetch_issue_states_fun: fn ["1571"], cache ->
        {:ok, [Agent.get(live, &elem(&1, 0))], cache}
      end,
      repair_outcome_gate_issue_fun: fn _issue -> false end,
      open_pull_requests_fun: fn _identifier -> flunk("repair of a closed issue does not require an open PR lookup") end,
      update_issue_state_fun: fn "1571", "done", "Closed" ->
        send(parent, :terminal_write)

        Agent.get_and_update(live, fn
          {issue, true} -> {{:error, {:github, :local_hold, %{hold: %{reset_at: reset_at}}}}, {issue, true}}
          {issue, false} -> {:ok, {%{issue | state_labels: ["done"]}, false}}
        end)
      end,
      emit_alert_fun: fn _topic, _opts -> :ok end
    ]

    {state, []} = MergedTicketReconciler.reconcile(%State{}, [], Keyword.put(opts, :now_fun, fn -> @now end))
    assert_received :terminal_write
    refute MapSet.member?(state.merged_ticket_reconciliations, {"1571", merge.id})

    Agent.update(live, fn {issue, true} -> {issue, false} end)
    {state, []} = MergedTicketReconciler.reconcile(state, [], Keyword.put(opts, :now_fun, fn -> DateTime.add(@now, 60, :second) end))
    refute_received :terminal_write
    assert {%Issue{state_labels: ["human-review"]}, false} = Agent.get(live, & &1)

    {state, []} = MergedTicketReconciler.reconcile(state, [], Keyword.put(opts, :now_fun, fn -> reset_at end))
    assert_received :terminal_write
    assert {%Issue{state: "Closed", state_labels: ["done"]}, false} = Agent.get(live, & &1)
    assert MapSet.member?(state.merged_ticket_reconciliations, {"1571", merge.id})
  end
end
