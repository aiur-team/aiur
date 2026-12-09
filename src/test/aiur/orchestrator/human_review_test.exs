defmodule Aiur.Orchestrator.HumanReviewTest do
  # `use Aiur.TestSupport` expands to `use ExUnit.Case` without `async: true`;
  # these tests mutate the global `human_review_ready_verifier` env and cannot
  # race async cases.
  use Aiur.TestSupport

  import ExUnit.CaptureLog

  alias Aiur.{AgentQueueStore, Issue}
  alias Aiur.AgentRunner.TurnPrompt
  alias Aiur.Executor.TakeoverAlert.Store
  alias Aiur.Orchestrator.{HumanReview, LifecycleFence, OperatorMessages, State, TrackerTasks}
  alias Aiur.TestSupport.Isolation

  test "a message queued during ready verification preserves its running provider" do
    owner = self()

    setup_verifier(fn _ ->
      send(owner, {:verification_started, self()})
      receive do: (:release -> :ok)
    end)

    issue = human_review_issue()
    runner = spawn(fn -> receive do: (:stop -> :ok) end)
    on_exit(fn -> send(runner, :stop) end)
    entry = %{issue: issue, identifier: issue.identifier, pid: runner, ref: make_ref(), control: %{status: :working, generation: 1}}
    state = %State{snapshot_key: self(), running: %{issue.id => entry}, queue_store: AgentQueueStore.new()}
    pending = HumanReview.maybe_deactivate_human_review_issue(state, issue)
    receive_barrier({:verification_started, worker})
    {:reply, {:ok, message_id}, current} = OperatorMessages.send_operator_message_call(pending, issue.identifier, %{kind: :text, body: "continue working"})
    assert LifecycleFence.handoff_blocked?(current, issue)
    send(worker, :release)
    receive_barrier({ref, result})
    {:handled, next} = TrackerTasks.result(current, ref, result)
    assert next.running[issue.id] == current.running[issue.id]
    assert Process.alive?(runner)
    assert AgentQueueStore.get(next.queue_store, message_id).status == :pending
  end

  test "recognizes the human review state" do
    assert HumanReview.human_review_state?("human-review")
    refute HumanReview.human_review_state?("todo")
  end

  defp setup_verifier(verifier_fun) do
    previous = Application.get_env(:aiur, :human_review_ready_verifier)
    Application.put_env(:aiur, :human_review_ready_verifier, verifier_fun)

    on_exit(fn ->
      if is_nil(previous) do
        Application.delete_env(:aiur, :human_review_ready_verifier)
      else
        Application.put_env(:aiur, :human_review_ready_verifier, previous)
      end
    end)
  end

  # The gate's only genuine reviewer verdict: unaddressed review-thread comments
  # on an unapproved pull request.
  defp unverified_review_threads_error do
    {:error,
     {:unverified_review_threads,
      %{
        issue_number: "2075",
        pr_number: 42,
        review_thread_ids: ["PRRT_1"],
        comment_ids: ["PRRC_1"],
        count: 1
      }}}
  end

  defp human_review_issue do
    %Issue{id: "2075", identifier: "repo#2075", state: "human-review", title: "t", labels: ["agent:human-review"]}
  end

  # #2075: a human-review ticket that fails its ready-verification reverts to
  # `agent:rework` — but only when an open PR exists, because `rework` means
  # "work exists and was rejected". With no open PR there is nothing a reviewer
  # rejected, so the honest restore is `todo` (make it dispatchable again, no
  # verdict). The revert is only ever driven by a genuine reviewer verdict
  # (`:unverified_review_threads`); an operational failure defers instead.
  test "a genuine unaddressed-thread verdict with no open PR reverts to todo, never rework" do
    setup_verifier(fn _issue_id -> unverified_review_threads_error() end)
    issue = human_review_issue()

    log =
      capture_log(fn ->
        state =
          HumanReview.maybe_deactivate_human_review_issue(%State{}, issue, rework_opts: [open_pr_fetcher: fn _issue_key -> {:ok, nil} end])

        assert state == %State{}
      end)

    assert log =~ "reverting to todo"
    refute log =~ "reverting to rework"
  end

  test "a genuine unaddressed-thread verdict with an open PR reverts to rework" do
    # Control: with an open PR the reviewer verdict is real, so the revert is
    # to `rework`, not `todo`.
    setup_verifier(fn _issue_id -> unverified_review_threads_error() end)
    issue = human_review_issue()

    log =
      capture_log(fn ->
        HumanReview.maybe_deactivate_human_review_issue(%State{}, issue, rework_opts: [open_pr_fetcher: fn _issue_key -> {:ok, %{number: 42}} end])
      end)

    assert log =~ "reverting to rework"
    refute log =~ "reverting to todo"
  end

  test "stale PR body evidence on a human-review transition reverts to rework" do
    setup_verifier(fn _issue_id ->
      {:error, {:stale_pr_body_evidence, %{pr_number: 42, head_sha: String.duplicate("b", 40), tested_head: String.duplicate("a", 40), reason: "Local tests Tested head does not match PR head"}}}
    end)

    issue = human_review_issue()

    log =
      capture_log(fn ->
        HumanReview.maybe_deactivate_human_review_issue(%State{}, issue, rework_opts: [open_pr_fetcher: fn _issue_key -> {:ok, %{"number" => 42, "head" => %{"sha" => String.duplicate("b", 40)}}} end])
      end)

    assert log =~ "reverting to rework"
    refute log =~ "verification deferred"
  end

  test "missing pre-PR evidence on a human-review transition returns the open PR to rework" do
    setup_verifier(fn "2075" -> {:error, {:missing_passing_pre_pr, Aiur.PrePrEvidence.repair_instructions()}} end)
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "memory")
    Aiur.WorkflowStore.force_reload()
    issue = human_review_issue()
    Isolation.with_app_env!(:aiur, :memory_tracker_issues, [issue])
    Process.put(:memory_tracker_recipient, self())
    on_exit(fn -> Aiur.WorkflowStore.force_reload() end)
    head = String.duplicate("b", 40)

    state =
      HumanReview.maybe_deactivate_human_review_issue(%State{}, issue, rework_opts: [open_pr_fetcher: fn "2075" -> {:ok, %{"number" => 42, "head" => %{"sha" => head}}} end])

    assert_receive {:memory_tracker_state_update, "2075", "rework"}, 1000
    assert state.rework_attempts[{"2075", head}] == 1
  end

  # The bound now converts the stuck review cycle into one fresh fixer turn.
  test "the rework limit dispatches only one fresh fixer for the same PR head" do
    setup_verifier(fn _issue_id -> unverified_review_threads_error() end)
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "memory")
    Aiur.WorkflowStore.force_reload()
    issue = human_review_issue()
    Isolation.with_app_env!(:aiur, :memory_tracker_issues, [issue])
    Process.put(:memory_tracker_recipient, self())
    on_exit(fn -> Aiur.WorkflowStore.force_reload() end)
    state = %State{rework_attempts: %{{"2075", "abc123"} => State.rework_attempt_limit()}}
    store = Module.concat(__MODULE__, :TakeoverStore)
    store_dir = Aiur.TestSupport.tmp_root!("human_review_takeover")
    {:ok, _pid} = Store.start_link(name: store, state_dir: store_dir)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(store_dir) end)
    parent = self()

    takeover_opts = [
      store: store,
      admission_fun: fn _state, _ticket, _entry -> :ok end,
      replace_fun: fn current, ticket, _entry, _pr, opts ->
        prompt = TurnPrompt.build_turn_prompt(ticket, opts, 1, nil)
        send(parent, {:fixer_dispatch, ticket, opts, prompt})
        {{:ok, :started}, current}
      end,
      open_pr_fetcher: fn _identifier -> {:ok, %{"number" => 42, "head" => %{"sha" => "abc123"}}} end,
      reviews_fetcher: fn _pr_number -> {:ok, takeover_reviews()} end
    ]

    rework_opts = [
      open_pr_fetcher: fn _issue_key -> {:ok, %{"number" => 42, "head" => %{"sha" => "abc123", "ref" => "aiur/2075-existing"}}} end,
      takeover_opts: takeover_opts
    ]

    log =
      capture_log(fn ->
        HumanReview.maybe_deactivate_human_review_issue(state, issue, rework_opts: rework_opts)
      end)

    assert log =~ "starting automatic fixer takeover"
    assert log =~ ":rework_attempt_limit_reached"
    assert_receive {:memory_tracker_state_update, "2075", "rework"}, 1000
    assert_receive {:fixer_dispatch, %{state: "rework"}, dispatch_opts, prompt}, 1000
    assert dispatch_opts[:fresh_session]
    assert dispatch_opts[:prior_work]
    assert dispatch_opts[:rework_head_sha] == "abc123"
    assert prompt =~ "11-1. `lib/a.ex:4`"
    assert prompt =~ "12-1. `lib/b.ex:8`"

    HumanReview.maybe_deactivate_human_review_issue(state, issue, rework_opts: rework_opts)
    refute_receive {:fixer_dispatch, _, _, _}, 100
  end

  defp takeover_reviews do
    now = DateTime.utc_now()

    [
      review("11", "lib/a.ex:4 first-round finding", "first-head", now |> DateTime.add(-1, :day) |> DateTime.to_iso8601()),
      review("12", "lib/b.ex:8 second-round finding", "second-head", DateTime.to_iso8601(now))
    ]
  end

  defp review(id, finding, commit_id, submitted_at) do
    %{
      "id" => id,
      "state" => "CHANGES_REQUESTED",
      "body" => "1. #{finding}",
      "commit_id" => commit_id,
      "submitted_at" => submitted_at,
      "user" => %{"login" => "reviewer"},
      authoritative: true
    }
  end

  # #2400: every error the gate can return other than `:unverified_review_threads`
  # is an infrastructure or operational fault, not a reviewer verdict — the
  # open-PR search or viewer-login fetch failed (rate limit, 5xx, timeout, auth),
  # or the threads read could not be classified. Reverting to `rework` on any of
  # those strands a healthy PR in a state whose rework turn has nothing to fix —
  # the addressed stale-CHANGES_REQUESTED loop #1756 keeps re-raising (#2400), as
  # the daemon did to #2361 when its transient gate fetch error was treated as a
  # verdict. These must *defer* (the ticket stays in `human-review` and the next
  # poll re-verifies) rather than revert to `rework` or `todo`.
  test "a non-verdict gate error defers even when an open PR exists" do
    setup_verifier(fn _issue_id -> {:error, {:github, :http, %{status: 500}}} end)
    issue = human_review_issue()

    log =
      capture_log(fn ->
        state =
          HumanReview.maybe_deactivate_human_review_issue(%State{}, issue, rework_opts: [open_pr_fetcher: fn _issue_key -> {:ok, %{number: 42}} end])

        assert state == %State{}
      end)

    assert log =~ "verification deferred"
    refute log =~ "reverting to rework"
    refute log =~ "reverting to todo"
  end

  test "a non-verdict gate error defers even with no open PR" do
    setup_verifier(fn _issue_id -> {:error, {:github_graphql_errors, [%{"type" => "FORBIDDEN"}]}} end)
    issue = human_review_issue()

    log =
      capture_log(fn ->
        state =
          HumanReview.maybe_deactivate_human_review_issue(%State{}, issue, rework_opts: [open_pr_fetcher: fn _issue_key -> {:ok, nil} end])

        assert state == %State{}
      end)

    assert log =~ "verification deferred"
    refute log =~ "reverting to rework"
    refute log =~ "reverting to todo"
  end

  # #2409: a local GitHub budget hold on the ready-verification (the guard
  # throttling a resource for a bounded window, surfaced raw as
  # `{:aiur, :locally_held, hold}` by `Transport.uncached_quota_request`) is a
  # transient infrastructure fault, not a reviewer verdict. It must *defer* the
  # transition — the ticket stays in `human-review` and the next poll re-verifies
  # — never revert to `rework`, which would strand a healthy PR in a state whose
  # rework turn has nothing to fix (the daemon did exactly that to #2409 when its
  # verification hit a hold).
  test "a local budget hold on the ready-verification defers, never reverts" do
    hold = %{reason: :shared_budget, resource: "core", reset_at: DateTime.add(DateTime.utc_now(), 30, :second)}
    setup_verifier(fn _issue_id -> {:error, {:aiur, :locally_held, hold}} end)
    issue = human_review_issue()

    log =
      capture_log(fn ->
        state =
          HumanReview.maybe_deactivate_human_review_issue(%State{}, issue, rework_opts: [open_pr_fetcher: fn _issue_key -> {:ok, %{number: 42}} end])

        assert state == %State{}
      end)

    assert log =~ "verification deferred"
    refute log =~ "reverting to rework"
    refute log =~ "reverting to todo"
  end
end
