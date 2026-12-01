defmodule Aiur.Orchestrator.CiLifecycle.TerminalPRTest do
  use Aiur.TestSupport

  import Aiur.CiLifecycleTestSupport

  alias Aiur.CiLifecycleTestSupport.RecordingGitHubClient
  alias Aiur.Events.GithubCIPoller
  alias Aiur.GitHub.{CIPollBatch, CIPollBatchTestSupport}
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.Orchestrator.CiLifecycle
  alias Aiur.Orchestrator.CiLifecycle.PrLessReview
  alias Aiur.Orchestrator.{CiWaitDraftStall, EventTopics, TrackerTasks}
  alias Aiur.Orchestrator.State

  setup :ci_lifecycle_setup

  test "a merged PR with no workpad moves a still-open ci-wait ticket to human review" do
    identifier = unique_identifier("merged-pr-review")
    RecordingGitHubClient.record_to(self())
    ticket = issue(identifier, "ci-wait")

    poll_terminal_ci(%State{}, ticket, %{
      decision: :pending,
      pull_request: %{"number" => 91, "state" => "merged"}
    })

    assert_received {:tracker_update, ^identifier, "human-review", [expected_state: "ci-wait"]}
  end

  test "a passing rerun moves an unpaused error ticket back to rework" do
    identifier = "error-ci-#{System.unique_integer([:positive])}"
    ticket = issue(identifier, "error")

    assert %State{} =
             EventTopics.route(%State{}, %{topic: "ticket.#{identifier}.ci.passed"},
               error_recovery_issue_fetcher: fn [^identifier] -> {:ok, [ticket]} end,
               error_recovery_transition_fun: fn issue, target ->
                 send(self(), {:recovered, issue.identifier, target})
                 :ok
               end
             )

    assert_received {:recovered, ^identifier, "rework"}
  end

  test "a passing CI event recovers from held ticket state without a tracker fetch" do
    identifier = "held-error-ci-#{System.unique_integer([:positive])}"

    ticket = %{
      identifier: identifier,
      identity: nil,
      title: "Held error ticket",
      url: "https://example.test/issues/#{identifier}",
      state: "error",
      labels: ["agent:error"]
    }

    assert %State{} =
             EventTopics.route(%State{}, %{topic: "ticket.#{identifier}.ci.passed"},
               error_recovery_snapshot_fun: fn ->
                 %Snapshot{status: :available, tickets: [ticket]}
               end,
               error_recovery_transition_fun: fn issue, target ->
                 send(self(), {:recovered, issue.identifier, issue.state, target})
                 :ok
               end
             )

    assert_received {:recovered, ^identifier, "error", "rework"}
  end

  test "a passing CI event leaves a paused error ticket untouched" do
    identifier = "paused-error-ci-#{System.unique_integer([:positive])}"
    ticket = %{issue(identifier, "error") | paused: true}

    EventTopics.route(%State{}, %{topic: "ticket.#{identifier}.ci.passed"},
      error_recovery_issue_fetcher: fn [_id] -> {:ok, [ticket]} end,
      error_recovery_transition_fun: fn _, _ -> flunk("paused tickets must not auto-recover") end
    )

    refute_received {:recovered, _, _}
  end

  test "a closed unmerged PR reports its cause and moves the ticket to rework" do
    identifier = unique_identifier("closed-pr-rework")
    RecordingGitHubClient.record_to(self())
    ticket = issue(identifier, "ci-wait")

    poll_terminal_ci(
      %State{},
      ticket,
      %{decision: :pending, pull_request: %{"number" => 92, "state" => "closed"}},
      alert_emitter: fn topic, opts -> send(self(), {:alert, topic, opts}) && :ok end
    )

    assert_received {:tracker_update, ^identifier, "rework", [expected_state: "ci-wait"]}
    assert_received {:tracker_comment, ^identifier, body}
    assert body =~ "pr_closed_unmerged"
    topic = "ticket.#{identifier}.pr.terminal_ci_wait"
    assert_received {:alert, ^topic, alert_opts}
    assert alert_opts[:needs_attention]
    assert alert_opts[:message] == body
  end

  test "a completed workpad sends a terminal CI-wait ticket for a human verdict" do
    identifier = "42"
    RecordingGitHubClient.record_to(self())
    ticket = issue(identifier, "ci-wait")
    previous_token = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "test-gh-token")
    on_exit(fn -> restore_env("GITHUB_TOKEN", previous_token) end)

    poll_terminal_ci(
      %State{},
      ticket,
      %{decision: :pending, pull_request: %{"number" => 93, "state" => "merged"}},
      bot_account: "worker",
      request_fun: fn request ->
        assert request.url =~ "/issues/42/comments?"

        {:ok,
         %{
           status: 200,
           body: [
             %{
               "user" => %{"login" => "Worker"},
               "updated_at" => "1",
               "body" => "## Agent Workpad\n\n- [x] Finish implementation"
             },
             %{
               "user" => %{"login" => "visitor"},
               "updated_at" => "2",
               "body" => "## Agent Workpad\n\n- [ ] Do more work"
             }
           ]
         }}
      end
    )

    assert_received {:tracker_update, ^identifier, "human-review", [expected_state: "ci-wait"]}

    assert_received {:tracker_comment, ^identifier,
                     "PR #93 merged. Waiting in human review for a verdict."}
  end

  test "a closed Refs PR on another branch is recovered without a CI verdict" do
    ticket = issue("42", "ci-wait")
    previous_token = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "test-gh-token")
    on_exit(fn -> restore_env("GITHUB_TOKEN", previous_token) end)

    opts = [
      terminal_open_pr_fetcher: fn _ -> {:ok, []} end,
      ci_wait_draft_alert_loader: fn -> MapSet.new() end,
      recent_merges_fun: fn -> [] end,
      ci_wait_workpad_fetcher: fn "42" -> "## Agent Workpad\n- [x] Finish implementation" end,
      request_fun: fn %{url: url} ->
        uri = URI.parse(url)
        assert uri.path == "/search/issues"
        assert URI.decode_query(uri.query)["q"] =~ "is:closed"

        {:ok,
         %{
           status: 200,
           body: %{
             "items" => [
               %{"number" => 94, "body" => "Refs #42", "pull_request" => %{"merged_at" => nil}}
             ]
           }
         }}
      end,
      draft_stall_comment: fn id, message -> send(self(), {:comment, id, message}) && :ok end,
      merged_pr_transition: fn state, issue ->
        send(self(), {:review, issue.identifier}) && {:ok, state}
      end,
      alert_emitter: fn topic, opts -> send(self(), {:alert, topic, opts}) && :ok end
    ]

    result = %{decision: :pending, pending_reason: :open_pr_not_yet_visible}

    state =
      CiWaitDraftStall.reconcile(
        %State{},
        ticket,
        result,
        true,
        Keyword.put(opts, :ci_wait_draft_now_ms, -9_000_000)
      )

    CiWaitDraftStall.reconcile(
      state,
      ticket,
      result,
      true,
      Keyword.put(opts, :ci_wait_draft_now_ms, -5_400_000)
    )

    assert_received {:review, "42"}
    assert_received {:comment, "42", message}
    assert message =~ "PR #94 closed without merging"
    assert_received {:alert, "ticket.42.pr.terminal_ci_wait", alert}
    assert alert[:message] == message
    assert alert[:needs_attention]
  end

  test "a newly observed open draft cancels an in-flight terminal lookup" do
    ticket = issue("42", "ci-wait")
    missing = %{decision: :pending, pending_reason: :open_pr_not_yet_visible}

    draft = %{
      decision: :pending,
      pending_reason: :draft_pull_request,
      pr_number: 95,
      draft?: true
    }

    opts = [
      ci_wait_draft_alert_loader: fn -> MapSet.new() end,
      terminal_open_pr_fetcher: fn _ ->
        receive do
          :release -> {:ok, []}
        after
          5_000 -> {:ok, []}
        end
      end
    ]

    start = 1_000

    state =
      CiWaitDraftStall.reconcile(
        %State{snapshot_key: self()},
        ticket,
        missing,
        true,
        Keyword.put(opts, :ci_wait_draft_now_ms, start)
      )

    waiting =
      CiWaitDraftStall.reconcile(
        state,
        ticket,
        missing,
        true,
        Keyword.put(opts, :ci_wait_draft_now_ms, start + 3_600_000)
      )

    assert [task_ref] = Map.keys(waiting.tracker_tasks)

    updated =
      CiWaitDraftStall.reconcile(
        waiting,
        ticket,
        draft,
        true,
        Keyword.put(opts, :ci_wait_draft_now_ms, start + 3_601_000)
      )

    assert :unhandled =
             TrackerTasks.result(updated, task_ref, {:ok, {94, "merged", "human-review"}})
  end

  test "an open replacement on a different branch blocks recovery of a linked terminal PR" do
    RecordingGitHubClient.record_to(self())
    ticket = issue("42", "ci-wait")
    terminal = %{decision: :pending, pull_request: %{"number" => 94, "state" => "closed"}}

    poll_terminal_ci(%State{}, ticket, terminal,
      terminal_open_pr_fetcher: fn _ ->
        {:ok, [%{"number" => 95, "body" => "Refs #42", "head" => %{"ref" => "replacement"}}]}
      end
    )

    refute_received {:tracker_update, "42", _, _}
  end

  test "the batch poller carries a non-closing merged PR into ci-wait rework" do
    identifier = "42"
    RecordingGitHubClient.record_to(self())
    ticket = issue(identifier, "ci-wait")
    result = terminal_poll_result(ticket, :merged, false)

    next =
      poll_terminal_ci(%State{}, ticket, result,
        ci_wait_workpad_fetcher: fn ^identifier ->
          "## Agent Workpad\n- [ ] Finish acceptance work"
        end
      )

    assert_received {:tracker_update, ^identifier, "rework", [expected_state: "ci-wait"]}
    assert_received {:tracker_comment, ^identifier, _body}

    poll_terminal_ci(next, %{ticket | state: "rework", state_labels: ["rework"]}, result)

    refute_received {:tracker_update, ^identifier, _state, _opts}
    refute_received {:tracker_comment, ^identifier, _body}
  end

  test "the batch poller reports a closed unmerged PR and leaves the ticket in rework" do
    identifier = "42"
    RecordingGitHubClient.record_to(self())
    ticket = issue(identifier, "ci-wait")
    result = terminal_poll_result(ticket, :closed, false)

    poll_terminal_ci(%State{}, ticket, result)

    assert_received {:tracker_update, ^identifier, "rework", [expected_state: "ci-wait"]}
    assert_received {:tracker_comment, ^identifier, body}
    assert body =~ "pr_closed_unmerged"
  end

  test "a closing merged PR on a closed ci-wait issue is repaired to done without rework or comment" do
    identifier = "42"
    RecordingGitHubClient.record_to(self())
    ticket = %{issue(identifier, "Closed") | state_labels: ["ci-wait"], labels: ["agent:ci-wait"]}
    result = terminal_poll_result(ticket, :merged, true)

    poll_terminal_ci(%State{}, ticket, result)

    assert_received {:tracker_update, ^identifier, "done", [expected_state: "Closed"]}
    refute_received {:tracker_update, ^identifier, "rework", _opts}
    refute_received {:tracker_comment, ^identifier, _body}
  end

  test "a terminal PR poll does not churn a human-review ticket back to ci-wait" do
    identifier = "42"
    ticket = issue(identifier, "human-review")
    batch = terminal_poll_batch(ticket, :merged, false)
    state = running_state(ticket, self(), :working, [])
    parent = self()

    next =
      Enum.reduce(1..3, state, fn _, acc ->
        CiLifecycle.poll_github_ci(%{acc | last_ci_poll_started_at_ms: nil},
          ci_issue_fetcher: fn ["ci-wait", "human-review"] -> {:ok, [ticket]} end,
          ci_batch: batch,
          ci_poller: fn [^identifier], opts ->
            {:ok, %{results: [result], errors: []}} = GithubCIPoller.poll([identifier], opts)
            send(parent, {:terminal_result, result})
            {:ok, %{results: [result], errors: []}}
          end,
          required_check_fetcher: fn _opts -> {:ok, []} end,
          request_fun: fn _request ->
            flunk("terminal PRs must skip base repair and CI evaluation")
          end,
          parked_ready_alert_loader: fn -> MapSet.new() end,
          draft_stall_alert_loader: fn -> MapSet.new() end
        )
      end)

    assert_received {:terminal_result, result}
    assert result.pending_reason == :pr_merged
    assert PrLessReview.no_pull_request?(result)
    refute_received {:tracker_update, ^identifier, _state, _opts}
    assert next.running[identifier].issue.state == "human-review"
  end

  defp poll_terminal_ci(state, ticket, result, opts \\ []) do
    poll_ci(
      state,
      ticket,
      result,
      Keyword.put_new(opts, :terminal_open_pr_fetcher, fn _ -> {:ok, []} end)
    )
  end

  defp terminal_poll_result(ticket, state, closes_ticket?) do
    batch = terminal_poll_batch(ticket, state, closes_ticket?)

    assert {:ok, %{results: [result], errors: []}} =
             GithubCIPoller.poll([ticket.identifier],
               ci_batch: batch,
               base_branch: "main",
               required_check_fetcher: fn _opts -> {:ok, []} end,
               request_fun: fn _request ->
                 flunk("terminal PRs must skip base repair and CI evaluation")
               end
             )

    assert result.decision == :pending

    assert result.pending_reason ==
             if(state == :merged, do: :pr_merged, else: :pr_closed_unmerged)

    assert result.pull_request["state"] == if(state == :merged, do: "merged", else: "closed")
    result
  end

  defp terminal_poll_batch(ticket, state, closes_ticket?) do
    previous_token = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "test-gh-token")

    try do
      node =
        CIPollBatchTestSupport.pull_request()
        |> Map.put("number", String.to_integer(ticket.identifier))
        |> Map.put("state", "CLOSED")
        |> Map.put("mergedAt", if(state == :merged, do: "2026-10-20T00:00:00Z", else: nil))
        |> Map.put("baseRefName", "develop")
        |> Map.put("closingIssuesReferences", %{
          "nodes" =>
            if(closes_ticket?,
              do: [%{"number" => String.to_integer(ticket.identifier)}],
              else: []
            ),
          "pageInfo" => %{"hasNextPage" => false}
        })

      assert {:ok, batch} =
               CIPollBatch.fetch([ticket.identifier],
                 request_fun: fn %{body: body} ->
                   assert body["query"] =~ "closingIssuesReferences(first: 100)"
                   CIPollBatchTestSupport.ci_response(node)
                 end,
                 branch_names_by_target: %{
                   ticket.identifier => "aiur/#{ticket.identifier}-ci-batch"
                 }
               )

      batch
    after
      restore_env("GITHUB_TOKEN", previous_token)
    end
  end
end
