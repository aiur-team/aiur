defmodule Aiur.Orchestrator.FinalMergeCompletionTest do
  use Aiur.TestSupport

  alias Aiur.{DecisionStore, Issue, RecentMerge}
  alias Aiur.GitHub.Issues.Normalize
  alias Aiur.GitHub.IssueState
  alias Aiur.GitHub.ResourceStore
  alias Aiur.Orchestrator.{CommentWake, EventTopics, MergedTicketReconciler, RetryEngine, State, TrackerTasks}
  alias Aiur.Orchestrator.PauseResume.WorkerControl

  defmodule GitHubTracker do
    def update_issue_state(id, target, opts) do
      IssueState.update_issue_state(id, target, Keyword.put(opts, :request_fun, Process.get(:final_merge_request)))
    end
  end

  test "a final merge clears lifecycle labels and closes the issue in one reconciliation" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo", tracker_label_prefix: "agent")
    :ok = Aiur.WorkflowStore.force_reload()
    prev_token = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "test-gh-token")
    ResourceStore.reset()

    on_exit(fn ->
      restore_env("GITHUB_TOKEN", prev_token)
      ResourceStore.reset()
    end)

    labels = ~w(agent:merging agent:human-review agent:paused agent:parked agent:queued agent:merge-queued agent:retrying agent:body-fix area:daemon)
    state_name = Normalize.extract_state(%{"state" => "open"}, labels, "agent")
    issue = %Issue{id: "issue-8129", identifier: "8129", state: state_name, labels: labels}
    {:ok, tracker} = Agent.start_link(fn -> %{"state" => "open", "labels" => Enum.map(labels, &%{"name" => &1})} end)
    Process.put(:final_merge_request, &respond(tracker, &1))

    {state, retained} = MergedTicketReconciler.reconcile(%State{}, [issue], opts(merge(1801, "Closes #8129"), tracker: GitHubTracker))
    assert retained == [], inspect(state.merged_ticket_reconciliation_failures)
    assert %{"state" => "closed", "labels" => labels} = Agent.get(tracker, & &1)
    assert MapSet.new(labels, & &1["name"]) == MapSet.new(~w(agent:done area:daemon))
  end

  test "a closing PR merged into a feature branch leaves the ticket active" do
    issue = %Issue{id: "issue-8129", identifier: "8129", state: "human-review"}
    merge = %{merge(1807, "Closes #8129") | base_ref: "feature/stack"}

    assert {_, [^issue]} =
             MergedTicketReconciler.reconcile(%State{}, [issue], opts(merge, update_issue_state_fun: fn _, _, _ -> flunk("a stacked merge cannot finish the ticket") end))
  end

  test "creator outcome and post-deploy checks share one durable Command after closure" do
    dir = Aiur.TestSupport.tmp_root!("merge-follow-up")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)
    store_opts = [name: nil, state_dir: dir, filesystem_sync_fun: fn -> :ok end, dispatch_delay_ms: 60_000, reconcile_delay_ms: 60_000]
    store = start_supervised!(Supervisor.child_spec({DecisionStore, store_opts}, restart: :temporary))
    issue = %Issue{id: "issue-8129", identifier: "8129", state: "human-review", labels: ["creator-facing"]}

    body =
      "Closes #8129\n\n" <>
        String.duplicate("Detailed PR context. ", 40) <>
        "\n\n## Local tests\n\nPost-deploy check: Verify the deployed artwork (operator: creator)."

    assert {:ok, event_merge} =
             RecentMerge.from_github_event(%{
               "type" => "PullRequestEvent",
               "repo" => %{"name" => "owner/repo"},
               "payload" => %{
                 "action" => "merged",
                 "pull_request" => %{
                   "number" => 1802,
                   "body" => body,
                   "head" => %{"ref" => "aiur/8129-artwork"},
                   "base" => %{"ref" => Aiur.Config.base_branch()},
                   "merged_at" => DateTime.to_iso8601(DateTime.utc_now())
                 }
               }
             })

    assert {:ok, merge} = event_merge |> RecentMerge.to_record() |> RecentMerge.decode_record()
    refute merge.summary =~ "Verify the deployed artwork"

    opts =
      opts(merge,
        update_issue_state_fun: fn "8129", "done", "human-review" -> :ok end,
        outcome_decisions_fun: fn -> DecisionStore.list(store) end,
        request_follow_up_fun: &DecisionStore.request(&1, &2, store)
      )

    # Replay independently to exercise idempotency in the Command store itself.
    for _ <- 1..2, do: assert({_, []} = MergedTicketReconciler.reconcile(%State{}, [issue], opts))

    assert [command] = DecisionStore.list(store)
    assert command.ticket.identifier == issue.identifier
    assert command.audience == :creator
    refute command.blocking
    assert command.context.long_context_markdown =~ "Record whether the delivered work meets"
    assert command.context.long_context_markdown =~ "Verify the deployed artwork (operator: creator)."
  end

  test "a live merge uses the complete published check when its body is truncated" do
    issue = %Issue{id: "issue-8129", identifier: "8129", state: "human-review"}
    check = "Verify the deployed artwork on the creator’s physical screen."
    parent = self()

    event = %{
      post_deploy_checks: [check],
      pr: %{"number" => 1807, "body" => "Closes #8129\n\n## Local tests\n\nPost-deploy check: Verify the dep", "merged_by" => %{"login" => "merger"}}
    }

    hooks = [
      completed_issue: issue,
      update_issue_state_fun: fn "8129", "done" -> :ok end,
      open_pull_requests_fun: fn _ -> {:ok, []} end,
      post_deploy_checklist_status_fun: fn -> {:error, :eacces} end,
      request_follow_up_fun: fn payload, _ ->
        send(parent, {:follow_up, payload.context.long_context_markdown})
        {:ok, :noop}
      end,
      merger_allowed_fun: fn _ -> true end,
      emit_alert_fun: fn _, _ -> :ok end
    ]

    CommentWake.mark_pr_merged_issue_done(%State{}, "8129", Keyword.merge(EventTopics.pr_merged_opts(event), hooks))
    assert_received {:follow_up, "- " <> ^check}
  end

  test "an unreadable outcome and checklist alert after the final write without holding the ticket" do
    issue = %Issue{id: "issue-8129", identifier: "8129", state: "human-review", labels: ["creator-facing"]}
    parent = self()

    opts =
      opts(merge(1803, "Closes #8129"),
        update_issue_state_fun: fn "8129", target, _ ->
          send(parent, {:written, target})
          :ok
        end,
        outcome_decisions_fun: fn -> :unavailable end,
        post_deploy_checklist_status_fun: fn -> {:error, :eacces} end,
        request_follow_up_fun: fn _payload, _opts -> {:error, :unavailable} end,
        emit_alert_fun: fn topic, alert -> send(parent, {:alert, topic, alert}) end
      )

    assert {_, []} = MergedTicketReconciler.reconcile(%State{}, [issue], opts)
    assert_received {:written, "done"}
    assert_received {:alert, "ticket.8129.agent.attention.merge_follow_up_unavailable", alert}
    assert alert[:reason] =~ "outcome_store_unavailable"
    assert alert[:reason] =~ "post_deploy_checklist_unavailable"
  end

  test "a partial Refs merge returns the ticket to todo before its second PR closes it" do
    issue = %Issue{id: "issue-8129", identifier: "8129", state: "human-review"}
    parent = self()

    common = [
      update_issue_state_fun: fn "8129", target, expected ->
        send(parent, {:written, target, expected})
        :ok
      end,
      reference_merge_reconciled_fun: fn _, _ -> false end,
      mark_reference_merge_reconciled_fun: fn _, _ -> :ok end,
      create_comment_fun: fn _, _ -> :ok end
    ]

    assert {state, []} = MergedTicketReconciler.reconcile(%State{}, [issue], opts(merge(1804, "Refs #8129"), common))
    assert_received {:written, "todo", "human-review"}
    refute_received {:written, "done", _}
    assert {_, []} = MergedTicketReconciler.reconcile(state, [%{issue | state: "merging"}], opts(merge(1805, "Closes #8129"), common))
    assert_received {:written, "done", "merging"}
  end

  test "completion cancels queued retry and auto-resume with or without a worker" do
    issue = %Issue{id: "issue-8129", identifier: "8129", state: "in-progress"}
    id = issue.id

    for runner? <- [true, false] do
      timer = Process.send_after(self(), :unexpected_retry, 60_000)
      token = make_ref()
      {running, monitor} = if runner?, do: worker(issue), else: {%{}, nil}

      initial = %State{
        running: running,
        claimed: MapSet.new([id]),
        auto_resume: %{id => %{attempt: 1}},
        retry_attempts: %{id => %{attempt: 1, timer_ref: timer, retry_token: token, identifier: issue.identifier}}
      }

      parent = self()

      opts =
        opts(merge(1806, "Closes #8129"),
          update_issue_state_fun: fn "8129", "done", "in-progress" -> :ok end,
          release_merge_lease_fun: fn ^issue ->
            send(parent, :released_lease)
            :ok
          end
        )

      assert {state, []} = MergedTicketReconciler.reconcile(initial, [issue], opts)
      assert state.running == %{}
      refute MapSet.member?(state.claimed, id)
      refute Map.has_key?(state.retry_attempts, id)
      refute Map.has_key?(state.auto_resume, id)
      assert_received :released_lease
      assert Process.read_timer(timer) == false
      assert {:noreply, ^state} = RetryEngine.handle_retry_message(state, id, token)
      if monitor, do: assert_receive({:DOWN, ^monitor, :process, _, _}, 1000)
    end
  end

  test "a worker resumed during the final tracker write still stops on completion" do
    issue = %Issue{id: "issue-8129", identifier: "8129", state: "in-progress"}
    {running, monitor} = worker(issue)
    paused = Map.update!(running, issue.id, &Map.put(&1, :control, %{status: :paused}))
    initial = %State{snapshot_key: self(), running: paused, claimed: MapSet.new([issue.id])}
    parent = self()
    merge = merge(1808, "Closes #8129")

    opts =
      opts(merge,
        pr_body: merge.summary,
        target_state: "done",
        completed_issue: issue,
        update_issue_state_fun: fn "8129", "done" ->
          send(parent, {:final_write_started, self()})

          receive do
            :finish_final_write -> :ok
          after
            3_000 -> {:error, :test_timeout}
          end
        end
      )

    state = CommentWake.mark_pr_merged_issue_done(initial, issue.identifier, opts)
    assert_receive {:final_write_started, writer}, 1000
    assert {:noreply, state} = WorkerControl.handle_worker_control_state(state, issue.id, :working, %{})
    assert get_in(state.running, [issue.id, :control, :status]) == :working
    state = put_in(state.running[issue.id][:session_id], "resumed-session")
    assert {ref, _} = Enum.find(state.tracker_tasks, fn {_ref, job} -> job.key == {:merged_comment, issue.identifier} end)
    send(writer, :finish_final_write)
    assert_receive {^ref, result}, 1000

    assert {:handled, completed} = TrackerTasks.result(state, ref, result)
    refute Map.has_key?(completed.running, issue.id)
    refute MapSet.member?(completed.claimed, issue.id)
    assert_receive {:DOWN, ^monitor, :process, _, _}, 1000
  end

  defp worker(issue) do
    wait_for_stop = fn ->
      receive do
        :stop -> :ok
      end
    end

    pid = start_supervised!(Supervisor.child_spec({Task, wait_for_stop}, id: make_ref()))
    {%{issue.id => %{identifier: issue.identifier, issue: issue, pid: pid, ref: nil}}, Process.monitor(pid)}
  end

  defp respond(tracker, %{method: :get}), do: {:ok, %{status: 200, body: Agent.get(tracker, & &1)}}

  defp respond(tracker, %{method: :post, body: %{"labels" => [label]}}) do
    Agent.update(tracker, &Map.update!(&1, "labels", fn labels -> Enum.uniq([%{"name" => label} | labels]) end))
    {:ok, %{status: 200}}
  end

  defp respond(tracker, %{method: :delete, url: url}) do
    label = url |> to_string() |> String.split("/") |> List.last() |> URI.decode()
    Agent.update(tracker, &Map.update!(&1, "labels", fn labels -> Enum.reject(labels, fn row -> row["name"] == label end) end))
    {:ok, %{status: 200}}
  end

  defp respond(tracker, %{method: :patch, body: %{"state" => state}}) do
    Agent.update(tracker, &Map.put(&1, "state", state))
    {:ok, %{status: 200}}
  end

  defp opts(merge, overrides) do
    Keyword.merge(
      [
        recent_merges_fun: fn -> [merge] end,
        now_fun: fn -> merge.merged_at end,
        open_pull_requests_fun: fn _ -> {:ok, []} end,
        post_deploy_checklist_status_fun: fn -> :ok end,
        post_deploy_checks_fun: fn -> [] end,
        observe_membership_fun: fn _, _ -> :ok end,
        set_terminal_verification_pending_fun: fn _, _ -> :ok end,
        clear_session_handle_fun: fn _ -> :ok end,
        resume_blockees_fun: fn state, _ -> state end,
        emit_alert_fun: fn _, _ -> :ok end
      ],
      overrides
    )
  end

  defp merge(number, body) do
    now = DateTime.utc_now()

    %RecentMerge{
      id: "owner/repo##{number}",
      repository: "owner/repo",
      number: number,
      url: "https://github.com/owner/repo/pull/#{number}",
      ticket_id: "8129",
      summary: body,
      merged_at: now,
      observation_source: :github_events,
      backfilled?: false,
      live_observed?: true,
      first_observed_at: now,
      last_observed_at: now,
      content_hash: "test"
    }
  end
end
