defmodule Aiur.Events.GithubCIPoller.SameHeadFlakeTest do
  use Aiur.TestSupport

  alias Aiur.CI.FailureDigest
  alias Aiur.Events.GithubCIPoller.{Recovery, RetryEvidence, RetryEvidenceOutbox}
  alias Aiur.GitHub.CIRecoveryStore
  alias Aiur.{Issue, JsonStore, LandingWatch.FlakeRecorder}
  alias Aiur.Orchestrator.{CiLifecycle, TrackerTasks}
  alias Aiur.OrchestratorDeactivateSupport.CIWatcherGitHubClient

  import Aiur.OrchestratorDeactivateSupport, only: [empty_orchestrator_state: 0, restore_application_env: 2]

  @head String.duplicate("a", 40)
  @url "https://github.com/test-org/test-repo/actions/runs/77/job/1"
  @test_name "ExampleTest :: test unstable"

  setup do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "test-org/test-repo")
    root = Aiur.TestSupport.tmp_root!("same_head_flake")
    File.mkdir_p!(root)

    opts = [
      token: "test-token",
      record_suspected: &FlakeRecorder.record_suspected/5,
      main_watch_history: :disabled,
      ci_recovery_path: Path.join(root, "recovery.json"),
      journal_path: Path.join(root, "landing.json"),
      ci_recovery_enabled: true,
      ci_recovery_max_per_head: 2,
      ci_recovery_observation: {:ok, %{"state" => "OPEN", "headRefOid" => @head, "isDraft" => false, "mergeQueueEntry" => nil}}
    ]

    %{issue: %Issue{id: "8308", identifier: "8308"}, red: %{decision: :failed, pr_number: 24, head_sha: @head, failures: [%{name: "test"}]}, opts: opts}
  end

  test "an unknown test on the changed head retries and both same-input passes reach one issue", ctx do
    run = fn attempt, conclusion, check_id ->
      Keyword.merge(ctx.opts, request_fun: github(attempt, conclusion), ci_failure_digest: fn _, _ -> {:ok, digest(check_id)} end)
    end

    assert %{decision: :pending, recovery: "rerun_requested"} = Recovery.recover(ctx.issue, ctx.red, run.(1, "failure", 1))
    assert_received {:rerun, 1}
    opts = run.(2, "success", 2)
    assert_review_handoff(ctx.issue, ctx.red, opts)
    refute_received {:created, _}
    request = opts[:request_fun]

    unavailable = fn
      %{method: :post, url: "https://api.github.com/repos/test-org/test-repo/issues"} -> {:error, :temporary_failure}
      message -> request.(message)
    end

    assert :ok = RetryEvidenceOutbox.drain(Keyword.merge(opts, ci_recovery_now: 1000, request_fun: unavailable))
    refute_received {:created, _}
    assert :ok = RetryEvidenceOutbox.drain(Keyword.put(opts, :ci_recovery_now, 1060))
    assert_received {:created, body}
    assert "flake" in body["labels"]
    assert body["body"] =~ @head
    assert body["body"] =~ "Same-input occurrences: 1"
    assert body["body"] =~ "<!-- aiur-suspected-flake -->"

    second = %{ctx.issue | id: "8309", identifier: "8309"}
    red = %{ctx.red | pr_number: 25}
    assert %{decision: :pending, recovery: "rerun_requested"} = Recovery.recover(second, red, run.(4, "failure", 8))
    assert_received {:rerun, 4}
    assert :ok = observe_pass(second, %{red | decision: :passed}, run.(5, "success", 9))
    assert_received {:updated, comment}
    assert comment["body"] =~ "Same-input occurrences: 2"

    assert :ok = observe_pass(second, %{red | decision: :passed}, run.(5, "success", 9))
    refute_received {:updated, _}
    refute_received {:created, _}
  end

  test "two unsuccessful retry rounds leave the PR red", ctx do
    for attempt <- 1..2 do
      opts = Keyword.merge(ctx.opts, request_fun: github(attempt, "failure"), ci_failure_digest: fn _, _ -> {:ok, digest(attempt)} end)
      assert %{decision: :pending, recovery: "rerun_requested"} = Recovery.recover(ctx.issue, ctx.red, opts)
      assert_received {:rerun, ^attempt}
    end

    opts = Keyword.merge(ctx.opts, request_fun: github(3, "failure"), ci_failure_digest: fn _, _ -> {:ok, digest(3)} end)
    assert %{decision: :failed} = Recovery.recover(ctx.issue, ctx.red, opts)
    refute_received {:rerun, _}
    refute_received {:created, _}
  end

  test "unchanged checks on a waiting head do not poll its Actions rerun", ctx do
    request = github(1, "failure")
    opts = Keyword.merge(ctx.opts, request_fun: request, ci_failure_digest: fn _, _ -> {:ok, digest(1)} end)
    assert %{decision: :pending, recovery: "rerun_requested"} = Recovery.recover(ctx.issue, ctx.red, opts)
    assert_received {:rerun, 1}

    parent = self()

    observe = fn
      %{method: :get, url: "https://api.github.com/repos/test-org/test-repo/actions/runs/77"} = call ->
        send(parent, :read_unchanged_run)
        request.(call)

      call ->
        request.(call)
    end

    assert %{decision: :pending, recovery: "rerun_pending"} = Recovery.recover(ctx.issue, ctx.red, Keyword.put(opts, :request_fun, observe))
    refute_received :read_unchanged_run
  end

  test "GitHub Actions retries an unannotated check from the observed head", ctx do
    check = %{id: 1, name: "test", url: @url, tests: [], truncated: false}
    red = %{ctx.red | failures: [%{id: 1, kind: "check_run", name: "test", url: @url}]}
    opts = Keyword.merge(ctx.opts, request_fun: github(1, "failure"), ci_failure_digest: fn _, _ -> {:ok, %FailureDigest{checks: [check]}} end)

    assert %{decision: :pending, recovery: "rerun_requested"} = Recovery.recover(ctx.issue, red, opts)
    assert_received {:rerun, 1}
    assert :ok = observe_pass(ctx.issue, %{red | decision: :passed}, Keyword.put(opts, :request_fun, github(2, "success")))
    refute_received {:created, _}
  end

  test "a different head in a retry observation cannot produce flake evidence", ctx do
    opts = Keyword.merge(ctx.opts, request_fun: github(1, "failure"), ci_failure_digest: fn _, _ -> {:ok, digest(1)} end)
    assert %{recovery: "rerun_requested"} = Recovery.recover(ctx.issue, ctx.red, opts)

    other = String.duplicate("b", 40)
    passed = Keyword.put(opts, :request_fun, github(2, "success", other))
    assert :ok = observe_pass(ctx.issue, %{ctx.red | decision: :passed, head_sha: other}, passed)
    assert :ok = observe_pass(ctx.issue, %{ctx.red | decision: :passed}, passed)
    refute_received {:created, _}
  end

  defp assert_review_handoff(issue, red, opts) do
    previous = for key <- [:github_client_module, :ci_watcher_recipient], into: %{}, do: {key, Application.get_env(:aiur, key)}
    Application.put_env(:aiur, :github_client_module, CIWatcherGitHubClient)
    Application.put_env(:aiur, :ci_watcher_recipient, self())
    on_exit(fn -> Enum.each(previous, fn {key, value} -> restore_application_env(key, value) end) end)

    result = Map.merge(red, %{decision: :passed, target: issue.identifier, draft?: false, reviewed_head?: false, failures: []})

    poll_opts =
      Keyword.merge(opts,
        ci_issue_fetcher: fn _states -> {:ok, [%{issue | state: "ci-wait"}]} end,
        ci_poller: fn [_target], _ -> {:ok, %{results: [result], errors: []}} end
      )

    owner = start_supervised!({Agent, fn -> nil end})

    {state, ref, observation} =
      Agent.get(owner, fn _ ->
        state = CiLifecycle.start_poll(empty_orchestrator_state(), &Function.identity/1, poll_opts)
        [ref] = Map.keys(state.tracker_tasks)
        receive_barrier({^ref, observation})
        {state, ref, observation}
      end)

    apply_without_retry_io(owner, state, ref, observation, opts)
    identifier = issue.identifier
    receive_barrier({:ci_watcher_update, ^identifier, "human-review"})
  end

  defp apply_without_retry_io(owner, state, ref, observation, opts) do
    session = :trace.session_create(:ci_retry_evidence, self(), [])
    on_exit(fn -> :trace.session_destroy(session) end)
    assert :trace.function(session, {JsonStore, :read, 2}, true, [:local]) == 1
    assert :trace.function(session, {JsonStore, :write!, 3}, true, [:local]) == 1
    :trace.process(session, owner, true, [:call])

    assert {:handled, _} = Agent.get(owner, fn _ -> TrackerTasks.result(state, ref, observation) end)

    delivery = :trace.delivered(session, owner)
    receive_barrier({:trace_delivered, ^owner, ^delivery})

    for path <- [opts[:ci_recovery_path], CIRecoveryStore.evidence_path(opts)] do
      refute_received {:trace, ^owner, :call, {JsonStore, :read, [^path, _]}}
      refute_received {:trace, ^owner, :call, {JsonStore, :write!, [^path, _, _]}}
    end
  end

  defp observe_pass(issue, result, opts) do
    :ok = RetryEvidence.observe(Map.put(result, :target, issue.identifier), opts)
    RetryEvidenceOutbox.drain(opts)
  end

  defp digest(id) do
    check = %{id: id, name: "test", url: @url, tests: [%{identity: @test_name, classification: :new_failure}], truncated: false}
    %FailureDigest{checks: [check], tests: check.tests, test_only: true}
  end

  defp github(attempt, conclusion, head \\ @head) do
    run = %{"id" => 77, "head_sha" => head, "run_attempt" => attempt, "conclusion" => conclusion, "status" => "completed", "name" => "test", "html_url" => @url}
    parent = self()

    fn
      %{method: :get, url: "https://api.github.com/search/issues?" <> _} ->
        ok(%{"items" => []})

      %{method: method, url: "https://api.github.com/repos/test-org/test-repo" <> path} = req ->
        github_action(method, path, run, parent, Map.get(req, :body))
    end
  end

  defp github_action(:get, "/actions/runs?" <> _, run, _parent, _body), do: ok(%{"workflow_runs" => [run]})

  defp github_action(:get, "/actions/runs/77" <> rest, run, _parent, _body) do
    if String.contains?(rest, "/jobs?") do
      ok(%{"total_count" => 1, "jobs" => [Map.take(run, ~w(name conclusion status))]})
    else
      ok(run)
    end
  end

  defp github_action(:post, "/actions/runs/77/rerun-failed-jobs", run, parent, _body) do
    send(parent, {:rerun, run["run_attempt"]})
    ok(%{})
  end

  defp github_action(:post, "/issues", _run, parent, body) do
    send(parent, {:created, body})
    ok(%{"number" => 700})
  end

  defp github_action(:post, "/issues/700/labels", _run, _parent, _body), do: ok([])

  defp github_action(:post, "/issues/700/comments", _run, parent, body) do
    send(parent, {:updated, body})
    ok(%{})
  end

  defp ok(body), do: {:ok, %{status: 200, body: body}}
end
