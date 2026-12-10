defmodule Aiur.Events.GithubCIPoller.InterruptedRunTest do
  use Aiur.TestSupport

  import Aiur.CiLifecycleTestSupport

  alias Aiur.CI.FailureDigest
  alias Aiur.Events.GithubCIPoller
  alias Aiur.GitHub.CIRecoveryStore
  alias Aiur.Orchestrator.CiLifecycle

  @pr %{"number" => 42, "head" => %{"sha" => "head", "ref" => "branch", "repo" => %{"full_name" => "owner/repo"}}, "base" => %{"ref" => "main", "sha" => "base"}, "draft" => false}
  @observation %{
    "state" => "OPEN",
    "headRefOid" => "head",
    "headRefName" => "branch",
    "headRepository" => %{"nameWithOwner" => "owner/repo"},
    "isDraft" => false,
    "mergeQueueEntry" => nil
  }

  setup :ci_lifecycle_setup

  setup do
    root = Aiur.TestSupport.tmp_root!("interrupted-run")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    parent = self()

    opts = [
      repo: "owner/repo",
      token: "test",
      required_check_fetcher: fn _ -> {:ok, [%{name: "required", app_id: nil}]} end,
      ci_recovery_observation: {:ok, @observation},
      ci_recovery_path: Path.join(root, "recovery.json"),
      ci_recovery_enabled: true,
      ci_recovery_now: 1000,
      ci_failure_digest: fn _, _ -> {:ok, %FailureDigest{}} end,
      main_watch_history: [%{sha: "base", checks: [%{name: "required", conclusion: "success"}]}],
      alert_emitter: fn topic, details ->
        send(parent, {:attention, topic, details[:message]})
        :ok
      end
    ]

    %{opts: opts}
  end

  test "a failed aggregate with a timed-out input reruns once and keeps waiting, while a failed input still routes to rework", %{opts: opts} do
    opts = Keyword.put(opts, :request_fun, actions([run(99, "failure")]))
    gate = job(3, "required", "failure", 15, 16)
    changes = %{job(1, "changes", "cancelled", 1, 5) | "check_suite_id" => 1001}
    workspace = %{job(2, "workspace", "cancelled", 2, 14) | "check_suite_id" => 1001}
    upstream = [changes, workspace]

    cancelled = poll([gate | upstream], opts)
    assert %{decision: :pending, pending_reason: :ci_cancelled} = cancelled
    assert GithubCIPoller.attention_hold?(cancelled)
    {issue, state, recorder} = waiting_ticket()
    waiting = apply_verdict(state, issue, cancelled, opts)
    assert %{decision: :pending, recovery: "rerun_requested"} = waiting.ci_lifecycle.poll_cache[issue.identifier]
    sync_recorder(recorder)
    refute_received {:recorded, _, {:tracker_update, _, "rework", _}}
    assert waiting.running[issue.id].control.status == :paused
    assert_received {:post, "/actions/runs/99/rerun"}

    # The replacement also stopped without completing CI.
    opts = Keyword.put(opts, :request_fun, actions([run(99, "cancelled", 2)]))
    assert %{decision: :pending, recovery: "interrupted_rerun_exhausted"} = GithubCIPoller.recover_failure(issue, cancelled, opts)
    assert_received {:attention, "ticket.3864.pr.ci_recovery.interrupted_rerun_exhausted", message}
    assert message =~ "ci: cancelled after 1 automatic rerun"
    assert %{decision: :pending, recovery: "interrupted_rerun_exhausted"} = GithubCIPoller.recover_failure(issue, cancelled, opts)
    refute_received {:attention, _, _}
    refute_received {:post, _}
    assert {:ok, %{"cycles" => 0, "interrupted_heads" => %{"head" => %{"count" => 1}}}} = CIRecoveryStore.read("3864", 42, opts)

    failed = poll([gate, job(4, "workspace", "failure", 2, 14), hd(upstream)], opts)
    assert %{decision: :failed, failures: [%{name: "required"}, %{name: "workspace"}]} = failed
    reworked = apply_verdict(waiting, issue, failed, opts)
    sync_recorder(recorder)
    assert reworked.running[issue.id].issue.state == "rework"
    assert_received {:recorded, _, {:event, %{topic: "ticket.3864.ci.failed"}}}
    refute_received {:post, _}
  end

  test "empty checks retry only the newest matching workflow run", %{opts: opts} do
    wrong_branch = Map.put(run(101, "cancelled"), "head_branch", "other-branch")
    newest = run(100, "cancelled")
    queued = %{newest | "status" => "queued", "conclusion" => nil}
    opts = Keyword.put(opts, :request_fun, actions([queued, run(99, "failure")]))
    {issue, state, recorder} = waiting_ticket()

    old_gate = job(3, "required", "failure", 15, 16)
    old_job = job(1, "changes", "cancelled", 1, 14)

    new_job = %{
      job(11, "changes", nil, 17, 18)
      | "status" => "in_progress",
        "check_suite_id" => "new-suite",
        "details_url" => "https://github.com/owner/repo/actions/runs/100/job/11"
    }

    interrupted = poll([old_gate, old_job, new_job], opts)
    still_waiting = apply_verdict(state, issue, interrupted, opts)
    sync_recorder(recorder)
    assert still_waiting.running[issue.id].issue.state == "ci-wait"
    refute_received {:recorded, _, {:tracker_update, _, "rework", _}}
    refute_received {:post, _}

    opts = Keyword.put(opts, :request_fun, actions([wrong_branch, newest, run(99, "cancelled")]))
    empty = poll([], opts)
    assert %{decision: :pending, pending_reason: :ci_not_observed} = empty
    waiting = apply_verdict(still_waiting, issue, empty, opts)
    assert %{decision: :pending, recovery: "rerun_requested"} = waiting.ci_lifecycle.poll_cache[issue.identifier]
    assert_received {:post, "/actions/runs/100/rerun"}
    refute_received {:post, _}
  end

  test "empty checks do not retry a manually cancelled workflow", %{opts: opts} do
    opts = Keyword.put(opts, :request_fun, actions([run(99, "cancelled")], "head", "cancelled"))
    {issue, state, _recorder} = waiting_ticket()
    empty = poll([], opts)

    waiting = apply_verdict(state, issue, empty, opts)
    assert %{decision: :pending, recovery: "rerun_skipped"} = waiting.ci_lifecycle.poll_cache[issue.identifier]
    assert_received {:attention, "ticket.3864.pr.ci_recovery.rerun_skipped", _}
    refute_received {:post, _}
  end

  test "empty checks back off workflow discovery and alert once per missing head", %{opts: opts} do
    opts = opts |> Keyword.delete(:ci_recovery_observation) |> Keyword.put(:request_fun, actions([]))
    {issue, state, _recorder} = waiting_ticket()
    empty = poll([], opts)

    first_poll = apply_verdict(state, issue, empty, opts)
    assert first_poll.running[issue.id].issue.state == "ci-wait"
    assert_workflow_discovery("head")
    refute_received {:attention, _, _}

    # Use a fresh poll state to prove that the backoff survives a daemon restart.
    waiting = apply_verdict(state, issue, empty, Keyword.put(opts, :ci_recovery_now, 1599))
    assert waiting.running[issue.id].issue.state == "ci-wait"
    refute_received {:discovery, _, _}
    refute_received {:attention, _, _}

    waiting = apply_verdict(waiting, issue, empty, Keyword.put(opts, :ci_recovery_now, 1600))
    assert_workflow_discovery("head")
    assert_received {:attention, "ticket.3864.pr.ci_recovery.workflow_run_missing", message}
    assert message =~ "head"

    waiting = apply_verdict(waiting, issue, empty, Keyword.put(opts, :ci_recovery_now, 2200))
    assert_workflow_discovery("head")
    refute_received {:attention, _, _}

    opts = Keyword.merge(opts, ci_recovery_now: 2800, request_fun: actions([run(99, "cancelled")]))
    waiting = apply_verdict(waiting, issue, empty, opts)
    assert %{decision: :pending, recovery: "rerun_requested"} = waiting.ci_lifecycle.poll_cache[issue.identifier]
    assert_received {:post, "/actions/runs/99/rerun"}
    assert {:ok, %{"interrupted_heads" => %{"head" => %{"count" => 1}}}} = CIRecoveryStore.read(issue.identifier, 42, opts)
  end

  test "a queued or successful workflow satisfies discovery while its checks are absent", %{opts: opts} do
    queued = %{run(99, nil) | "status" => "queued"}
    opts = opts |> Keyword.delete(:ci_recovery_observation) |> Keyword.put(:request_fun, actions([queued]))
    {issue, state, _recorder} = waiting_ticket()
    empty = poll([], opts)

    waiting = apply_verdict(state, issue, empty, opts)
    assert_workflow_discovery("head")
    refute_received {:attention, _, _}

    waiting = apply_verdict(waiting, issue, empty, Keyword.put(opts, :ci_recovery_now, 1599))
    refute_received {:discovery, _, _}

    success = Keyword.merge(opts, ci_recovery_now: 1600, request_fun: actions([run(99, "success")]))
    waiting = apply_verdict(waiting, issue, empty, success)
    assert_workflow_discovery("head")
    refute_received {:attention, _, _}
    refute_received {:post, _}

    next_opts = Keyword.merge(opts, ci_recovery_now: 1601, request_fun: actions([], "next-head"))
    apply_verdict(waiting, issue, %{empty | head_sha: "next-head"}, next_opts)
    assert_workflow_discovery("next-head")
    refute_received {:attention, _, _}
  end

  defp assert_workflow_discovery(sha) do
    assert_received {:discovery, :graphql, ^sha}
    assert_received {:discovery, :actions, ^sha}
    refute_received {:discovery, _, _}
  end

  defp waiting_ticket do
    recorder = start_recorder("ticket.3864.ci.failed")
    issue = %{issue("3864", "ci-wait") | state_labels: ["ci-wait"]}
    state = issue |> running_state(recorder, :paused, paused_reason: :ci_wait) |> CiLifecycle.pause_issue_for_ci_wait(issue)
    {issue, state, recorder}
  end

  defp apply_verdict(state, issue, verdict, opts) do
    poll_ci(state, issue, verdict,
      ci_recovery: fn target, result, _poll_opts -> GithubCIPoller.recover_failure(target, result, opts) end,
      ci_failure_commenter: fn _, _ -> :ok end
    )
  end

  defp poll(checks, opts) do
    batch = %{"3864" => %{pull_request: @pr, check_runs: checks, commit_status: %{"statuses" => []}}}
    assert {:ok, %{results: [verdict]}} = GithubCIPoller.poll(["3864"], Keyword.put(opts, :ci_batch, batch))
    verdict
  end

  defp actions(runs, sha \\ "head", job_conclusion \\ "timed_out") do
    parent = self()

    fn request ->
      path = URI.parse(request.url).path |> String.replace_prefix("/repos/owner/repo", "")

      case {request.method, path} do
        {:post, "/graphql"} ->
          send(parent, {:discovery, :graphql, sha})
          ok(%{"data" => %{"repository" => %{"pullRequest" => %{@observation | "headRefOid" => sha}}}})

        {:get, "/actions/runs"} ->
          assert URI.decode_query(URI.parse(request.url).query)["head_sha"] == sha
          send(parent, {:discovery, :actions, sha})
          ok(%{"workflow_runs" => runs})

        {:get, "/actions/runs/" <> remainder} when remainder in ["99/attempts/1/jobs", "100/attempts/1/jobs"] ->
          ok(%{"jobs" => [%{"id" => 1, "conclusion" => job_conclusion}], "total_count" => 1})

        {:get, "/check-runs/1/annotations"} ->
          ok([%{"path" => ".github", "annotation_level" => "failure", "message" => "The operation was canceled."}])

        {:get, "/actions/runs/" <> id} ->
          ok(Enum.find(runs, &(Integer.to_string(&1["id"]) == id)))

        {:post, path} ->
          send(parent, {:post, path})
          {:ok, %{status: 202, body: %{}, headers: []}}
      end
    end
  end

  defp run(id, conclusion, attempt \\ 1) do
    %{
      "id" => id,
      "name" => "ci",
      "workflow_id" => 17,
      "head_sha" => "head",
      "head_branch" => "branch",
      "head_repository" => %{"full_name" => "owner/repo"},
      "run_attempt" => attempt,
      "status" => "completed",
      "conclusion" => conclusion,
      "html_url" => "https://github.com/owner/repo/actions/runs/#{id}"
    }
  end

  defp job(id, name, conclusion, start, stop) do
    now = ~U[2026-01-01 00:00:00Z]

    %{
      "id" => id,
      "name" => name,
      "conclusion" => conclusion,
      "status" => "completed",
      "check_suite_id" => "suite",
      "workflow_id" => 17,
      "started_at" => now |> DateTime.add(start) |> DateTime.to_iso8601(),
      "completed_at" => now |> DateTime.add(stop) |> DateTime.to_iso8601(),
      "details_url" => "https://github.com/owner/repo/actions/runs/99/job/#{id}"
    }
  end

  defp ok(body), do: {:ok, %{status: 200, body: body, headers: []}}
end
