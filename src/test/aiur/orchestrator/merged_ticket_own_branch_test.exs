defmodule Aiur.Orchestrator.MergedTicketOwnBranchTest do
  use ExUnit.Case, async: true

  alias Aiur.{Issue, RecentMerge}
  alias Aiur.Orchestrator.{MergedTicketReconciler, State}

  @merged_at ~U[2026-08-10 00:00:00Z]
  @now ~U[2026-08-10 01:00:00Z]

  test "a successful empty-body lookup leaves the ticket open and is final on later polls" do
    issue = issue()
    parent = self()

    opts =
      Keyword.put(reconciliation_opts(parent, merged_pr(nil)), :fetch_merge_closing_evidence_fun, fn "owner/repo", 1600, _opts ->
        send(parent, :looked_up_closing_evidence)
        {:ok, "", []}
      end)

    assert {state, [^issue]} = MergedTicketReconciler.reconcile(%State{}, [issue], opts)
    assert_received :looked_up_closing_evidence

    later = Keyword.put(opts, :now_fun, fn -> DateTime.add(@now, 300, :second) end)
    assert {_, [^issue]} = MergedTicketReconciler.reconcile(state, [issue], later)
    refute_received :looked_up_closing_evidence
    refute_received {:transition, _, _, _}
  end

  test "a sparse event lookup failure leaves the ticket open until the closing body can be recovered" do
    issue = issue()
    parent = self()
    opts = reconciliation_opts(parent, merged_pr(nil))
    unavailable = Keyword.put(opts, :fetch_merge_closing_evidence_fun, fn _, _, _ -> {:error, :timeout} end)

    assert {state, [^issue]} = MergedTicketReconciler.reconcile(%State{}, [issue], unavailable)
    refute_received {:transition, _, _, _}

    recovered =
      Keyword.merge(opts,
        now_fun: fn -> DateTime.add(@now, 300, :second) end,
        fetch_merge_closing_evidence_fun: fn "owner/repo", 1600, _opts -> {:ok, "Closes #1570", []} end
      )

    assert {_, []} = MergedTicketReconciler.reconcile(state, [issue], recovered)
    assert_received {:transition, "1570", "done", "human-review"}
  end

  test "GitHub closing references count only for the ticket's repository" do
    request = fn %{method: :post, body: %{"variables" => %{owner: "owner", repo: "repo", number: number}}} when number in [1600, 1601] ->
      {:ok,
       %{
         status: 200,
         body: %{
           "data" => %{
             "repository" => %{
               "pullRequest" => %{
                 "merged" => true,
                 "body" => "Implements the accepted work.",
                 "closingIssuesReferences" => %{
                   "nodes" => [
                     %{"number" => 1570, "repository" => %{"nameWithOwner" => "Owner/Repo"}},
                     %{"number" => 1571, "repository" => %{"nameWithOwner" => "other/repo"}}
                   ]
                 }
               }
             }
           }
         }
       }}
    end

    merge = merged_pr("Implements the accepted work.")
    other_merge = %{merge | ticket_id: "1571", number: 1601, id: "owner/repo#1601"}
    other_issue = %Issue{id: "issue-1571", identifier: "1571", state: "human-review"}

    opts =
      Keyword.merge(reconciliation_opts(self(), merge),
        recent_merges_fun: fn -> [merge, other_merge] end,
        token: "test-token",
        request_fun: request
      )

    assert {_, [^other_issue]} = MergedTicketReconciler.reconcile(%State{}, [issue(), other_issue], opts)
    assert_received {:transition, "1570", "done", "human-review"}
    refute_received {:transition, "1571", _, _}
  end

  test "a hold refusal defers writes for five minutes and permits a later retry" do
    issue = issue()
    parent = self()
    opts = reconciliation_opts(parent, merged_pr("Closes #1570"))

    held =
      Keyword.put(opts, :update_issue_state_fun, fn "1570", "done", "human-review" ->
        send(parent, :refused)
        {:error, {:operator_hold, "needs-triage"}}
      end)

    assert {state, [^issue]} = MergedTicketReconciler.reconcile(%State{}, [issue], held)
    assert_received :refused

    assert {state, [^issue]} =
             MergedTicketReconciler.reconcile(state, [issue], Keyword.put(held, :now_fun, fn -> DateTime.add(@now, 299, :second) end))

    refute_received :refused

    assert {_, []} =
             MergedTicketReconciler.reconcile(state, [issue], Keyword.put(opts, :now_fun, fn -> DateTime.add(@now, 300, :second) end))

    assert_received {:transition, "1570", "done", "human-review"}
  end

  defp issue, do: %Issue{id: "issue-1570", identifier: "1570", state: "human-review"}

  defp reconciliation_opts(parent, merge) do
    [
      recent_merges_fun: fn -> [merge] end,
      now_fun: fn -> @now end,
      update_issue_state_fun: fn identifier, state_name, expected_state ->
        send(parent, {:transition, identifier, state_name, expected_state})
        :ok
      end,
      open_pull_requests_fun: fn _identifier -> {:ok, []} end
    ]
  end

  defp merged_pr(summary) do
    %RecentMerge{
      id: "owner/repo#1600",
      repository: "owner/repo",
      number: 1600,
      url: "https://github.com/owner/repo/pull/1600",
      summary: summary,
      head_ref: "aiur/1570-accepted-work",
      ticket_id: "1570",
      merged_at: @merged_at,
      observation_source: :github_events,
      backfilled?: false,
      live_observed?: true,
      first_observed_at: @merged_at,
      last_observed_at: @merged_at,
      content_hash: "hash"
    }
  end
end
