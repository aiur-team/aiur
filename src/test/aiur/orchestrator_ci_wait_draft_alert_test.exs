defmodule Aiur.OrchestratorCiWaitDraftAlertTest do
  use Aiur.TestSupport

  alias Aiur.Issue
  alias Aiur.Orchestrator.{CiLifecycle, CiWaitDraftStall, State, TrackerTasks}

  setup do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "github")
    :ok
  end

  test "alerts after a draft has remained in ci-wait without requiring a worker rewake" do
    identifier = "ci-wait-draft-#{System.unique_integer([:positive])}"
    topic = "ticket.#{identifier}.pr.draft_ci_wait"
    ref = make_ref()
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait"}
    result = %{decision: :pending, pending_reason: :draft_pull_request, pr_number: 943, draft?: true}

    emitter = fn alert_topic, opts ->
      send(self(), {:alert, ref, alert_topic, opts})
      :ok
    end

    first = poll_ci(%State{}, issue, result, emitter, 1_000)
    refute_received {:alert, ^ref, ^topic, _opts}

    _overdue = poll_ci(first, issue, result, emitter, 1_000 + 5 * 60_000)

    assert_received {:alert, ^ref, ^topic, alert_opts}
    assert Keyword.get(alert_opts, :needs_attention) == true
  end

  test "moves an unattended draft ticket to rework with a reason comment and attention" do
    identifier = "ci-wait-draft-rework-#{System.unique_integer([:positive])}"
    topic = "ticket.#{identifier}.pr.draft_ci_wait"
    ref = make_ref()
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait"}
    result = %{decision: :pending, pending_reason: :draft_pull_request, pr_number: 951, draft?: true}

    emitter = fn alert_topic, opts ->
      send(self(), {:alert, ref, alert_topic, opts})
      :ok
    end

    previous_recipient = Application.get_env(:aiur, :memory_tracker_recipient)
    previous_issues = Application.get_env(:aiur, :memory_tracker_issues)
    Application.put_env(:aiur, :memory_tracker_recipient, self())
    Application.put_env(:aiur, :memory_tracker_issues, [issue])

    on_exit(fn ->
      if previous_recipient, do: Application.put_env(:aiur, :memory_tracker_recipient, previous_recipient), else: Application.delete_env(:aiur, :memory_tracker_recipient)
      if previous_issues, do: Application.put_env(:aiur, :memory_tracker_issues, previous_issues), else: Application.delete_env(:aiur, :memory_tracker_issues)
    end)

    comment = fn id, body ->
      send(self(), {:comment, id, body})
      :ok
    end

    transition = fn state, ticket ->
      send(self(), {:transition, ticket.identifier, "rework"})
      {:ok, state}
    end

    first = poll_ci(%State{}, issue, result, emitter, 1_000, comment, transition)
    overdue = poll_ci(first, issue, result, emitter, 1_000 + 60 * 60_000, comment, transition)

    assert is_struct(overdue, State)
    assert_received {:comment, ^identifier, "PR is still a draft; finish and mark ready"}
    assert_received {:transition, ^identifier, "rework"}
    assert_received {:alert, ^ref, ^topic, alert_opts}
    assert Keyword.get(alert_opts, :needs_attention)
    assert alert_opts[:message] =~ identifier
    assert alert_opts[:message] =~ "#951"
    assert MapSet.member?(overdue.ci_lifecycle.ci_wait_draft_recovered, identifier)
  end

  test "#8102 moves a ci-wait ticket with no open PR to rework with a reason comment and attention" do
    identifier = "ci-wait-no-pr-#{System.unique_integer([:positive])}"
    topic = "ticket.#{identifier}.pr.draft_ci_wait"
    ref = make_ref()
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait"}
    result = %{decision: :pending, pending_reason: :open_pr_not_yet_visible}
    emitter = fn alert_topic, opts -> send(self(), {:alert, ref, alert_topic, opts}) && :ok end
    comment = fn id, body -> send(self(), {:comment, id, body}) && :ok end

    transition = fn state, ticket ->
      send(self(), {:transition, ticket.identifier, "rework"})
      {:ok, state}
    end

    first = poll_ci(%State{}, issue, result, emitter, 1_000, comment, transition)
    refute_received {:transition, ^identifier, _}
    overdue = poll_ci(first, issue, result, emitter, 1_000 + 60 * 60_000, comment, transition)

    assert_received {:comment, ^identifier, "No open PR; commit, push and open the PR"}
    assert_received {:transition, ^identifier, "rework"}
    assert_received {:alert, ^ref, ^topic, alert_opts}
    assert alert_opts[:needs_attention]
    assert alert_opts[:message] =~ "no open PR"
    assert MapSet.member?(overdue.ci_lifecycle.ci_wait_draft_recovered, identifier)
  end

  # aiur #5316: PR #7303 merged from another branch, yet "No open PR" was posted again weeks later.
  test "#8114 recovers a Refs merge from another branch on a negative monotonic clock" do
    parent = self()
    identifier = "#{5316_000 + System.unique_integer([:positive])}"
    topic = "ticket.#{identifier}.pr.terminal_ci_wait"
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait", branch_name: "aiur/#{identifier}-recreated"}
    result = %{decision: :pending, pending_reason: :open_pr_not_yet_visible}
    emitter = fn alert_topic, opts -> send(parent, {:alert, alert_topic, opts}) && :ok end
    comment = fn id, body -> send(parent, {:comment, id, body}) && :ok end
    rework = fn state, ticket -> send(parent, {:transition, ticket.identifier, "rework"}) && {:ok, state} end
    review = fn state, ticket -> send(parent, {:transition, ticket.identifier, "human-review"}) && {:ok, state} end

    opts = [
      merged_pr_fetcher: fn branch -> send(parent, {:branch_lookup, branch}) && {:ok, nil} end,
      merged_pr_searcher: fn number ->
        {:ok, [%{"number" => 7100, "body" => "Mentions ##{number} only"}, %{"number" => 7303, "body" => "Refs ##{number}"}]}
      end,
      ci_wait_workpad_fetcher: fn _ -> nil end,
      merged_pr_transition: review
    ]

    start = -10_000_000
    first = poll_ci(%State{}, issue, result, emitter, start, comment, rework, opts)
    rewoken = poll_ci(first, issue, result, emitter, start + 5 * 60_000, comment, rework, opts)
    _later = poll_ci(rewoken, issue, result, emitter, start + 60 * 60_000, comment, rework, opts)

    branch = issue.branch_name
    assert_received {:branch_lookup, ^branch}
    assert_received {:comment, ^identifier, "PR #7303 merged. Waiting in human review for a verdict."}
    assert_received {:transition, ^identifier, "human-review"}
    refute_received {:comment, ^identifier, _another}
    refute_received {:transition, ^identifier, "rework"}
    assert_received {:alert, ^topic, alert_opts}
    assert alert_opts[:needs_attention]
    assert alert_opts[:message] =~ "#7303"
    refute_received {:alert, ^topic, _opts}
  end

  test "#8255 caches a no-merged-PR answer so rewake and timeout search once, then recover as before" do
    parent = self()
    identifier = "#{8256_000 + System.unique_integer([:positive])}"
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait", branch_name: "aiur/#{identifier}"}
    result = %{decision: :pending, pending_reason: :open_pr_not_yet_visible}
    comment = fn id, body -> send(parent, {:comment, id, body}) && :ok end
    rework = fn state, ticket -> send(parent, {:transition, ticket.identifier, "rework"}) && {:ok, state} end
    opts = [merged_pr_fetcher: fn _ -> {:ok, nil} end, merged_pr_searcher: fn _ -> send(parent, :searched) && {:ok, []} end]
    emitter = fn _topic, _opts -> :ok end

    first = poll_ci(%State{}, issue, result, emitter, 1_000, comment, rework, opts)
    rewoken = poll_ci(first, issue, result, emitter, 1_000 + 5 * 60_000, comment, rework, opts)
    _overdue = poll_ci(rewoken, issue, result, emitter, 1_000 + 60 * 60_000, comment, rework, opts)

    assert_received :searched
    refute_received :searched
    assert_received {:comment, ^identifier, "No open PR; commit, push and open the PR"}
    assert_received {:transition, ^identifier, "rework"}
  end

  test "#8255 backs off failed merged-PR lookups and recovers after the third failure" do
    parent = self()
    identifier = "#{8257_000 + System.unique_integer([:positive])}"
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait", branch_name: "aiur/#{identifier}"}
    result = %{decision: :pending, pending_reason: :open_pr_not_yet_visible}
    comment = fn id, body -> send(parent, {:comment, id, body}) && :ok end
    transition = fn state, ticket -> send(parent, {:transition, ticket.identifier, "rework"}) && {:ok, state} end

    opts = [
      ci_wait_draft_timeout_minutes: 60,
      ci_wait_rewake_minutes: 5,
      terminal_open_pr_fetcher: fn _ -> {:ok, []} end,
      merged_pr_fetcher: fn _branch -> {:ok, nil} end,
      merged_pr_searcher: fn _number -> send(parent, :lookup) && {:error, :rate_limited} end,
      draft_stall_comment: comment,
      draft_stall_transition: transition
    ]

    state = CiWaitDraftStall.reconcile(%State{}, issue, result, true, Keyword.put(opts, :ci_wait_draft_now_ms, 1_000))
    first_failure = CiWaitDraftStall.reconcile(state, issue, result, true, Keyword.put(opts, :ci_wait_draft_now_ms, 3_601_000))
    assert_received :lookup

    backed_off = CiWaitDraftStall.reconcile(first_failure, issue, result, true, Keyword.put(opts, :ci_wait_draft_now_ms, 3_631_000))
    refute_received :lookup

    second_failure = CiWaitDraftStall.reconcile(backed_off, issue, result, true, Keyword.put(opts, :ci_wait_draft_now_ms, 3_661_000))
    assert_received :lookup
    refute_received {:comment, ^identifier, _}

    recovered = CiWaitDraftStall.reconcile(second_failure, issue, result, true, Keyword.put(opts, :ci_wait_draft_now_ms, 3_781_000))
    assert_received :lookup
    assert_received {:comment, ^identifier, "No open PR; commit, push and open the PR"}
    assert_received {:transition, ^identifier, "rework"}
    assert MapSet.member?(recovered.ci_lifecycle.ci_wait_draft_recovered, identifier)
    refute Map.has_key?(Map.get(recovered.ci_lifecycle, :ci_wait_draft_merged, %{}), identifier)
    assert recovered.ci_lifecycle.ci_wait_draft_merged_failures[identifier].failures == 3
  end

  test "returns a merged PR with unfinished work to rework when the asynchronous lookup completes" do
    parent = self()
    identifier = "#{8255_000 + System.unique_integer([:positive])}"
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait", branch_name: "aiur/#{identifier}"}
    result = %{decision: :pending, pending_reason: :open_pr_not_yet_visible}

    fetcher = fn _branch ->
      send(parent, {:lookup_started, self()})
      # Released only after reconcile returns; an inline lookup gives up after 2 s and finds nothing.
      receive do
        :release -> {:ok, %{"number" => 7303}}
      after
        2_000 -> {:ok, nil}
      end
    end

    opts = fn now_ms ->
      [
        ci_wait_draft_now_ms: now_ms,
        ci_wait_draft_timeout_minutes: 60,
        ci_wait_rewake_minutes: 5,
        ci_wait_draft_alert_loader: fn -> MapSet.new() end,
        alert_emitter: fn topic, opts -> send(parent, {:alert, topic, opts}) && :ok end,
        draft_stall_comment: fn id, body -> send(parent, {:comment, id, body}) && :ok end,
        draft_stall_transition: fn state, _ticket -> send(parent, :rework) && {:ok, state} end,
        merged_pr_transition: fn state, _ticket -> send(parent, :human_review) && {:ok, state} end,
        ci_wait_workpad_fetcher: fn ^identifier -> "## Agent Workpad\n\n- [x] First PR\n- [ ] Finish acceptance work" end,
        terminal_open_pr_fetcher: fn _ -> {:ok, []} end,
        merged_pr_fetcher: fetcher
      ]
    end

    seen = CiWaitDraftStall.reconcile(%State{snapshot_key: self()}, issue, result, true, opts.(1_000))
    {elapsed_us, pending} = :timer.tc(fn -> CiWaitDraftStall.reconcile(seen, issue, result, true, opts.(1_000 + 60 * 60_000)) end)
    assert elapsed_us < 100_000
    assert TrackerTasks.running?(pending, {:ci_wait_merged_pr, identifier})
    # A second tick while the lookup is in flight must not start another one.
    pending = CiWaitDraftStall.reconcile(pending, issue, result, true, opts.(2_000 + 60 * 60_000))

    assert_receive {:lookup_started, worker}, 1_000
    refute_received {:lookup_started, _another}
    refute_received {:comment, _, _}
    assert [task_ref] = Map.keys(pending.tracker_tasks)

    send(worker, :release)
    assert_receive {^task_ref, found}, 1_000
    assert {:handled, done} = TrackerTasks.result(pending, task_ref, found)

    assert_received {:comment, ^identifier, "PR #7303 merged. Returning this ticket to rework."}
    assert_received :rework
    refute_received :human_review
    topic = "ticket.#{identifier}.pr.terminal_ci_wait"
    assert_received {:alert, ^topic, alert_opts}
    assert alert_opts[:needs_attention]
    assert done.ci_lifecycle.ci_wait_draft_merged[identifier] == {7303, "merged", "rework"}
    assert MapSet.member?(done.ci_lifecycle.ci_wait_draft_recovered, identifier)
  end

  test "does not mark recovery complete when the state write fails" do
    identifier = "ci-wait-draft-retry-#{System.unique_integer([:positive])}"
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait"}
    result = %{decision: :pending, pending_reason: :draft_pull_request, pr_number: 953, draft?: true}
    ref = make_ref()

    emitter = fn topic, opts ->
      send(self(), {:alert, ref, topic, opts})
      :ok
    end

    comment = fn _id, _body ->
      send(self(), {:comment, ref})
      :ok
    end

    failing_transition = fn state, _ticket ->
      send(self(), {:transition, ref})
      {:error, :tracker_unavailable, state}
    end

    state = poll_ci(%State{}, issue, result, emitter, 1_000, comment, failing_transition)
    state = poll_ci(state, issue, result, emitter, 1_000 + 60 * 60_000, comment, failing_transition)
    assert MapSet.member?(state.ci_lifecycle.ci_wait_draft_comments, identifier)
    state = poll_ci(state, issue, result, emitter, 1_000 + 61 * 60_000, comment, failing_transition)

    refute MapSet.member?(Map.get(state.ci_lifecycle, :ci_wait_draft_recovered, MapSet.new()), identifier)
    assert MapSet.member?(state.ci_lifecycle.ci_wait_draft_comments, identifier)
    assert_received {:comment, ^ref}
    refute_received {:comment, ^ref}
    assert_received {:transition, ^ref}
    assert_received {:transition, ^ref}
    refute_received {:transition, ^ref}
    assert_received {:alert, ^ref, _, _}
  end

  test "moves to rework despite an attention failure and retries the alert after departure" do
    identifier = "ci-wait-draft-alert-retry-#{System.unique_integer([:positive])}"
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait"}
    result = %{decision: :pending, pending_reason: :draft_pull_request, pr_number: 954, draft?: true}
    ref = make_ref()

    emitter = fn topic, opts ->
      attempt = Process.get(:draft_alert_attempt, 0) + 1
      Process.put(:draft_alert_attempt, attempt)
      result = if attempt == 1, do: {:error, :temporarily_unavailable}, else: :ok
      send(self(), {:alert_attempt, ref, topic, opts, result})
      result
    end

    transition = fn state, _ticket ->
      send(self(), {:transition, ref})
      {:ok, state}
    end

    comment = fn _id, _body -> :ok end
    state = poll_ci(%State{}, issue, result, emitter, 1_000, comment, transition)
    state = poll_ci(state, issue, result, emitter, 1_000 + 60 * 60_000, comment, transition)

    assert_received {:alert_attempt, ^ref, _, _, {:error, :temporarily_unavailable}}
    assert_received {:transition, ^ref}
    assert MapSet.member?(state.ci_lifecycle.ci_wait_draft_recovered, identifier)

    state =
      CiWaitDraftStall.resolve_departed(state, [],
        ci_wait_draft_alert_loader: fn -> MapSet.new() end,
        alert_emitter: emitter
      )

    assert_received {:alert_attempt, ^ref, _, _, :ok}
    refute Map.has_key?(state.ci_lifecycle.ci_wait_draft_pending_alerts, identifier)
    assert MapSet.member?(state.ci_lifecycle.ci_wait_draft_alerts, identifier)
  end

  test "leaves an overdue draft ticket alone while a worker is live" do
    identifier = "ci-wait-draft-live-#{System.unique_integer([:positive])}"
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait"}
    result = %{decision: :pending, pending_reason: :draft_pull_request, pr_number: 952, draft?: true}
    ref = make_ref()

    emitter = fn topic, opts ->
      send(self(), {:alert, ref, topic, opts})
      :ok
    end

    state = poll_ci(%State{}, issue, result, emitter, 1_000)
    state = put_in(state.running[identifier], %{pid: self(), control: %{status: :working}})

    _state = poll_ci(state, issue, result, emitter, 1_000 + 61 * 60_000)

    refute_received {:alert, ^ref, _, _}
    refute_received {:comment, _, _}
    refute_received {:memory_tracker_state_update, _, _}
  end

  test "does not recover paused or parked draft tickets" do
    ref = make_ref()
    result = %{decision: :pending, pending_reason: :draft_pull_request, pr_number: 955, draft?: true}

    emitter = fn topic, opts ->
      send(self(), {:alert, ref, topic, opts})
      :ok
    end

    comment = fn identifier, body ->
      send(self(), {:comment, ref, identifier, body})
      :ok
    end

    transition = fn state, issue ->
      send(self(), {:transition, ref, issue.identifier})
      {:ok, state}
    end

    held_cases = [
      {:issue_pause, fn issue -> %{issue | paused: true} end, nil},
      {:issue_park, fn issue -> %{issue | parked: true} end, nil},
      {:running_pause, fn issue -> issue end, %{pid: self(), control: %{status: :paused}, paused_reason: :operator_pause}},
      {:running_park, fn issue -> issue end, %{pid: self(), control: %{status: :working}, operator_parked: true}},
      {:lifecycle_fence, fn issue -> issue end, %{pid: self(), control: %{status: :working}, lifecycle_fence: %{pending_item_ids: MapSet.new([955])}}}
    ]

    for {suffix, adjust_issue, running_entry} <- held_cases do
      identifier = "ci-wait-draft-held-#{suffix}-#{System.unique_integer([:positive])}"
      issue = adjust_issue.(%Issue{id: identifier, identifier: identifier, state: "ci-wait"})
      initial = %State{}
      initial = if running_entry, do: put_in(initial.running[identifier], running_entry), else: initial

      first = poll_ci(initial, issue, result, emitter, 1_000, comment, transition)
      _overdue = poll_ci(first, issue, result, emitter, 1_000 + 61 * 60_000, comment, transition)

      refute_received {:alert, ^ref, _, _}
      refute_received {:comment, ^ref, ^identifier, _}
      refute_received {:transition, ^ref, ^identifier}
    end
  end

  test "starts the recovery timeout after the live worker stops" do
    identifier = "ci-wait-draft-idle-reset-#{System.unique_integer([:positive])}"
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait"}
    result = %{decision: :pending, pending_reason: :draft_pull_request, pr_number: 956, draft?: true}
    ref = make_ref()

    emitter = fn topic, opts ->
      send(self(), {:alert, ref, topic, opts})
      :ok
    end

    comment = fn id, body ->
      send(self(), {:comment, ref, id, body})
      :ok
    end

    transition = fn state, ticket ->
      send(self(), {:transition, ref, ticket.identifier})
      {:ok, state}
    end

    at = 1_000
    first = poll_ci(%State{}, issue, result, emitter, at, comment, transition)
    working = put_in(first.running[identifier], %{pid: self(), control: %{status: :working}})
    worker_seen_at = at + 61 * 60_000
    state = poll_ci(working, issue, result, emitter, worker_seen_at, comment, transition)

    assert state.ci_lifecycle.ci_wait_draft_since[identifier] == {:draft, worker_seen_at}
    refute_received {:comment, ^ref, _, _}
    refute_received {:transition, ^ref, _}

    stopped = update_in(state.running, &Map.delete(&1, identifier))
    state = poll_ci(stopped, issue, result, emitter, worker_seen_at + 59 * 60_000, comment, transition)

    refute MapSet.member?(Map.get(state.ci_lifecycle, :ci_wait_draft_recovered, MapSet.new()), identifier)
    refute_received {:comment, ^ref, _, _}
    refute_received {:transition, ^ref, _}

    state = poll_ci(state, issue, result, emitter, worker_seen_at + 60 * 60_000, comment, transition)

    assert MapSet.member?(state.ci_lifecycle.ci_wait_draft_recovered, identifier)
    assert_received {:comment, ^ref, ^identifier, "PR is still a draft; finish and mark ready"}
    assert_received {:transition, ^ref, ^identifier}
  end

  test "resolves when the draft clears and starts a fresh alert delay on re-entry" do
    identifier = "ci-wait-draft-reentry-#{System.unique_integer([:positive])}"
    alert_topic = "ticket.#{identifier}.pr.draft_ci_wait"
    resolved_topic = alert_topic <> ".resolved"
    ref = make_ref()
    issue = %Issue{id: identifier, identifier: identifier, state: "ci-wait"}
    draft = %{decision: :pending, pending_reason: :draft_pull_request, pr_number: 944, draft?: true}
    ready = %{decision: :pending, pending_reason: :required_checks_pending, pr_number: 944, draft?: false}

    emitter = fn topic, opts ->
      send(self(), {:alert, ref, topic, opts})
      :ok
    end

    state = poll_ci(%State{}, issue, draft, emitter, 1_000)
    state = poll_ci(state, issue, draft, emitter, 301_000)
    assert_received {:alert, ^ref, ^alert_topic, _opts}

    state = poll_ci(state, issue, ready, emitter, 302_000)
    assert_received {:alert, ^ref, ^resolved_topic, resolved_opts}
    assert Keyword.get(resolved_opts, :needs_attention) == false

    state = poll_ci(state, issue, draft, emitter, 400_000)
    refute_received {:alert, ^ref, ^alert_topic, _opts}

    state = poll_ci(state, issue, draft, emitter, 700_000)
    assert_received {:alert, ^ref, ^alert_topic, alert_opts}
    assert Keyword.get(alert_opts, :needs_attention) == true

    outside_ci_wait = %{issue | state: "in-progress"}
    _state = poll_ci(state, outside_ci_wait, draft, emitter, 701_000)
    assert_received {:alert, ^ref, ^resolved_topic, resolved_opts}
    assert Keyword.get(resolved_opts, :needs_attention) == false
  end

  defp poll_ci(state, issue, result, emitter, now_ms, comment \\ nil, transition \\ nil, extra \\ []) do
    # Each call is a separate tick; a published :ci cadence must not skip it (#4360).
    opts =
      [
        ci_failure_digest: fn _, _ -> {:ok, %Aiur.CI.FailureDigest{}} end,
        parked_ready_alert_loader: fn -> MapSet.new() end,
        draft_stall_alert_loader: fn -> MapSet.new() end,
        ci_issue_fetcher: fn ["ci-wait", "human-review"] -> {:ok, [issue]} end,
        ci_poller: fn [target], _opts -> {:ok, %{results: [Map.put(result, :target, target)], errors: []}} end,
        alert_emitter: emitter,
        ci_wait_draft_now_ms: now_ms,
        ci_wait_draft_timeout_minutes: 60,
        ci_wait_rewake_minutes: 5,
        terminal_open_pr_fetcher: fn _ -> {:ok, []} end,
        tracker: Aiur.Memory.Tracker
      ]
      |> maybe_put(:draft_stall_comment, comment)
      |> maybe_put(:draft_stall_transition, transition)
      |> Keyword.merge(extra)

    CiLifecycle.poll_github_ci(%{state | last_ci_poll_started_at_ms: nil}, opts)
  end

  defp maybe_put(opts, _key, nil), do: opts
  defp maybe_put(opts, key, value), do: Keyword.put(opts, key, value)
end
