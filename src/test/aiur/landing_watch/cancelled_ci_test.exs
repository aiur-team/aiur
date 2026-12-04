defmodule Aiur.LandingWatch.CancelledCITest do
  use Aiur.TestSupport

  alias Aiur.Events.GithubCIPoller.{Recovery, RetryEvidence}
  alias Aiur.GitHub.CIRecoveryStore
  alias Aiur.{Issue, LandingWatch}
  alias Aiur.LandingWatch.Journal

  @head String.duplicate("a", 40)
  @repo "aiur-team/aiur"
  @branch "topic"
  @now 900_000
  @runs_path "https://api.github.com/repos/#{@repo}/actions/runs?head_sha=#{@head}&event=pull_request&per_page=100"
  @annotations_path "https://api.github.com/repos/#{@repo}/check-runs/123/annotations?per_page=100"
  @rerun_path "https://api.github.com/repos/#{@repo}/actions/runs/81/rerun"

  setup do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: @repo)
    root = Aiur.TestSupport.tmp_root!("landing_cancelled_ci")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    {:ok, path: Path.join(root, "journal.json")}
  end

  test "an armed PR gets one whole-workflow rerun and one attention if it is cancelled again", %{path: path} do
    assert :ok = LandingWatch.process(observation(), opts(path, [run(81, 2)]))
    assert_received {:rerun, 81}

    assert :ok = LandingWatch.process(observation(), opts(path, [run(81, 2)]))
    refute_received {:attention, _, _}

    for _ <- 1..2 do
      assert :ok = LandingWatch.process(observation(), opts(path, [run(81, 3)]))
    end

    assert_received {:attention, "system.pr_42.pr.ci_recovery.interrupted_rerun_exhausted", message}
    assert message =~ "81"
    assert message =~ @head
    refute_received {:attention, _, _}
    refute_received {:rerun, _}
    assert {:ok, %{"merge_group_requeues" => [@now]}} = Journal.state(journal_path: path)
  end

  test "a cancelled workflow without a timeout does not spend a slot or rerun", %{path: path} do
    opts = opts(path, [run(81, 1)], fresh_pr(), "The operation was canceled.")

    assert :ok = LandingWatch.process(observation(), opts)
    assert_received :annotations_read
    refute_received {:rerun, _}
    assert {:ok, state} = Journal.state(opts)
    refute Map.has_key?(state, "merge_group_requeues")
  end

  test "revalidates the PR head after finding a cancelled run and skips it after a push", %{path: path} do
    fresh = %{fresh_pr() | "headRefOid" => String.duplicate("b", 40)}
    assert :ok = LandingWatch.process(observation(), opts(path, [run(81, 1)], fresh))
    assert_received :pr_revalidated
    refute_received {:rerun, _}
  end

  test "an unconfirmed submission raises one attention when the attempt never advances", %{path: path} do
    opts = opts(path, [run(81, 1)])
    assert :ok = LandingWatch.process(observation(), opts)
    assert_received {:rerun, 81}

    opts = Keyword.put(opts, :now_ms, @now + 600_000)
    assert :ok = LandingWatch.process(observation(), opts)
    assert :ok = LandingWatch.process(observation(), opts)
    assert_received {:attention, "system.pr_42.pr.ci_recovery.rerun_unconfirmed", message}
    assert message =~ "no replacement attempt"
    refute_received {:attention, _, _}
    refute_received {:rerun, _}
  end

  test "a newer workflow run supersedes the cancelled one even if the newer run is pending", %{path: path} do
    newer = %{run(82, 1) | "status" => "queued", "conclusion" => nil}
    assert :ok = LandingWatch.process(observation(), opts(path, [run(81, 1), newer]))
    assert_received :runs_listed
    refute_received {:rerun, _}

    # A same-head run may also start while the watcher revalidates the PR.
    opts = opts(path, [run(81, 1)])
    request = opts[:request_fun]

    late_run = fn
      %{method: :get, url: @runs_path} = call ->
        if Process.get(:checked_head), do: {:ok, %{status: 200, body: %{"workflow_runs" => [run(81, 1), newer], "total_count" => 2}}}, else: request.(call)

      %{method: :post, url: "https://api.github.com/graphql"} = call ->
        Process.put(:checked_head, true)
        request.(call)

      call ->
        request.(call)
    end

    assert :ok = LandingWatch.process(observation(), Keyword.put(opts, :request_fun, late_run))
    assert_received :pr_revalidated
    refute_received :annotations_read
    refute_received {:rerun, _}
  end

  test "an approved unarmed PR waits for an available shared requeue slot", %{path: path} do
    raw = %{"headRefOid" => @head, "reviewDecision" => "APPROVED", "reviews" => %{"nodes" => [%{"commit" => %{"oid" => @head}}]}}
    observation = %{observation() | auto_merge_request: nil, raw: raw}
    fresh = Map.merge(%{fresh_pr() | "autoMergeRequest" => nil}, raw)

    assert {:ok, 4} = Journal.reserve_automatic_rerun_slots(@now, 4, journal_path: path)
    opts = opts(path, [run(81, 1)], fresh)
    assert :ok = LandingWatch.process(observation, opts)
    refute_received {:rerun, _}

    assert :ok = LandingWatch.process(observation, Keyword.put(opts, :now_ms, @now + 900_000))
    assert_received {:rerun, 81}
  end

  test "a landing watcher rerun and a CI poller rerun share the same claim", %{path: path} do
    {observation, opts} = linked(path)
    assert :ok = LandingWatch.process(observation, opts)
    assert_received {:rerun, 81}

    issue = %Issue{id: "42", identifier: "42"}
    run_url = "https://github.com/#{@repo}/actions/runs/81/job/1"
    result = %{pr_number: 42, head_sha: @head, decision: :pending, pending_reason: :ci_cancelled, cancelled_checks: [%{"conclusion" => "cancelled", "details_url" => run_url}]}

    assert %{recovery: "approved_landing_pr"} = Recovery.recover(issue, result, Keyword.put(opts, :ci_recovery_enabled, true))
    refute_received {:rerun, _}

    # A poller that already read its snapshot before the watcher claimed this run
    # still cannot reserve it when persisting its attempt.
    result = Map.put(result, :ci_failure_digest, %{checks: []})
    runs = [%{"id" => 81, "attempt" => 2, "name" => "ci"}]
    assert {:error, :interrupted_attempt_already_claimed} = RetryEvidence.persist_attempt(issue, result, runs, [], div(@now, 1000), opts)
  end

  test "a poller rerun already in the journal blocks the landing watcher without spending a slot", %{path: path} do
    {observation, opts} = linked(path)
    issue = %Issue{id: "42", identifier: "42"}
    result = %{pr_number: 42, head_sha: @head, pending_reason: :ci_cancelled, ci_failure_digest: %{checks: []}}
    runs = [%{"id" => 81, "attempt" => 1, "name" => "ci"}]

    assert {:ok, [%{"id" => 81}]} = RetryEvidence.persist_attempt(issue, result, runs, [], div(@now, 1000), opts)
    assert :ok = LandingWatch.process(observation, opts)
    refute_received {:rerun, _}
    assert {:ok, state} = Journal.state(opts)
    refute Map.has_key?(state, "merge_group_requeues")
  end

  test "a paused ticket remains subject to managed policy withdrawal", %{path: path} do
    {observation, opts} = linked(path)
    {:ok, settings} = Aiur.Config.settings()
    settings = put_in(settings.merge_policy.review_policy, %{"mode" => "required", "basis" => "engineering"})

    opts =
      Keyword.merge(opts,
        policy_settings: fn -> {:ok, settings} end,
        ticket_state_fun: fn "42", _ -> {:ok, %{state: "human-review", paused?: true}} end,
        policy_withdraw_fun: fn 42, _ ->
          send(self(), :withdrawn)
          {:ok, []}
        end
      )

    assert :ok = LandingWatch.process(observation, opts)
    assert_received :withdrawn
    refute_received :runs_listed
    refute_received {:rerun, _}
  end

  test "retries an interrupted landing reservation before the rerun was sent", %{path: path} do
    {observation, opts} = linked(path)
    assert {:ok, _} = CIRecoveryStore.claim_landing_rerun("42", 42, @head, 81, opts)

    assert :ok = LandingWatch.process(observation, opts)
    assert_received {:rerun, 81}
    assert :ok = LandingWatch.process(observation, opts)
    refute_received {:rerun, _}
  end

  defp linked(path) do
    branch = "aiur/42-topic"
    observation = put_in(observation().rest["head"]["ref"], branch)
    opts = opts(path, [%{run(81, 1) | "head_branch" => branch}], %{fresh_pr() | "headRefName" => branch})
    {observation, Keyword.put(opts, :ticket_state_fun, fn "42", _ -> {:ok, "ci-wait"} end)}
  end

  defp opts(path, runs, pr \\ fresh_pr(), annotation \\ "The job has exceeded the maximum execution time of 15m0s") do
    test = self()

    [
      journal_path: path,
      now_ms: @now,
      base_branch: "main",
      token: "test-gh-token",
      retry_arm_fun: fn _, _ -> :ok end,
      ci_recovery_path: path <> ".ci",
      request_fun: fn
        %{method: :get, url: @runs_path} ->
          send(test, :runs_listed)
          {:ok, %{status: 200, body: %{"workflow_runs" => runs, "total_count" => length(runs)}}}

        %{method: :post, url: "https://api.github.com/graphql", body: %{"variables" => variables}} ->
          assert variables[:number] == 42 or variables["number"] == 42
          send(test, :pr_revalidated)
          {:ok, %{status: 200, body: %{"data" => %{"repository" => %{"pullRequest" => pr}}}}}

        %{method: :get, url: "https://api.github.com/repos/" <> path}
        when path in [
               "#{@repo}/actions/runs/81/attempts/1/jobs?per_page=100&page=1",
               "#{@repo}/actions/runs/81/attempts/2/jobs?per_page=100&page=1"
             ] ->
          {:ok,
           %{
             status: 200,
             body: %{"jobs" => [%{"id" => 123, "conclusion" => "cancelled"}], "total_count" => 1}
           }}

        %{method: :get, url: @annotations_path} ->
          send(test, :annotations_read)
          {:ok, %{status: 200, body: [%{"path" => ".github", "annotation_level" => "failure", "message" => annotation}]}}

        %{method: :post, url: @rerun_path} ->
          send(test, {:rerun, 81})
          {:ok, %{status: 201}}

        request ->
          flunk("unexpected recovery request #{inspect(request)}")
      end,
      alert_emitter: fn topic, details ->
        send(test, {:attention, topic, details[:message]})
        :ok
      end
    ]
  end

  defp observation do
    %{
      number: 42,
      head: @head,
      state: "OPEN",
      draft?: false,
      base: "main",
      ci_rollup: "FAILURE",
      mergeable: "MERGEABLE",
      merge_queue_entry: nil,
      auto_merge_request: %{},
      raw: %{},
      rest: %{"head" => %{"ref" => @branch, "repo" => %{"full_name" => @repo}}, "base" => %{"repo" => %{"full_name" => @repo}}}
    }
  end

  defp fresh_pr do
    %{
      "headRefOid" => @head,
      "headRefName" => @branch,
      "headRepository" => %{"nameWithOwner" => @repo},
      "baseRefName" => "main",
      "state" => "OPEN",
      "isDraft" => false,
      "mergeQueueEntry" => nil,
      "autoMergeRequest" => %{},
      "reviewDecision" => "REVIEW_REQUIRED",
      "mergeable" => "MERGEABLE"
    }
  end

  defp run(id, attempt) do
    %{
      "id" => id,
      "name" => "ci",
      "head_sha" => @head,
      "head_branch" => @branch,
      "head_repository" => %{"full_name" => @repo},
      "status" => "completed",
      "conclusion" => "cancelled",
      "run_attempt" => attempt
    }
  end
end
