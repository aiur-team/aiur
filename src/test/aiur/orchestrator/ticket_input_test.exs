defmodule Aiur.Orchestrator.TicketInputTest do
  use Aiur.TestSupport.WebhookEquivalenceFixture

  alias Aiur.{AgentQueueStore, AgentRunner, Issue}
  alias Aiur.Events.{Exchange, GithubWebhook}
  alias Aiur.Events.GithubCommentsPoller.Publish
  alias Aiur.GitHub.AgentMarker
  alias Aiur.Opencode.ActiveTurns
  alias Aiur.Orchestrator.{EventTopics, OperatorMessages, Reconciler, State, TrackerTasks}

  @repo "owner/repo"
  @editor "test-operator"
  @body "Use the refreshed <scope> when you continue."
  @intake_daemon "intake-daemon[bot]"

  defmodule Trust do
    def trusted?("test-operator"), do: true
    def trusted?(_actor), do: false
  end

  setup do
    classifier = Aiur.Events.TrustClassifier
    previous = Application.get_env(:aiur, classifier)
    Application.put_env(:aiur, classifier, Trust)
    on_exit(fn -> restore_app_env(classifier, previous) end)
    :ok
  end

  test "an issue description edit reaches the live worker at its next checkpoint" do
    issue = issue("in-progress")
    assert_live_checkpoint(issue, webhook_event(issue, :description))
  end

  test "a polled issue comment reaches the live worker at its next checkpoint" do
    issue = issue("in-progress")
    topic = topic(issue, :comment)
    :ok = Exchange.subscribe(topic)
    assert {:ok, _, _} = Publish.publish_issue_comment(issue.identifier, comment(@editor, @body), @repo)
    assert_live_checkpoint(issue, legacy_clear_threads(await_event(topic), parked_opts(issue)))
  end

  test "an issue comment older than a creator verdict is not queued for the live worker" do
    issue = issue("in-progress")

    action_id = "action-#{issue.identifier}"

    {queue_store, _verdict} =
      Aiur.AgentQueue.operator_message(issue.identifier, "new creator verdict",
        action_id: action_id,
        correlation: %{decision_id: "decision-#{issue.identifier}", action_id: action_id},
        persist_across_restart?: true
      )
      |> then(&AgentQueueStore.enqueue(AgentQueueStore.new(), &1))

    event = %{
      topic: topic(issue, :comment),
      source: :github,
      ticket_input: :comment,
      author_trusted?: true,
      id: 123,
      comment: %{"created_at" => DateTime.add(DateTime.utc_now(), -2, :second) |> DateTime.to_iso8601()}
    }

    routed = EventTopics.route(%{state(issue, :working) | queue_store: queue_store}, event)

    assert [%{action_id: ^action_id}] = AgentQueueStore.list_pending(routed.queue_store, issue.identifier)
  end

  test "a PR review comment older than a creator verdict does not withdraw or wake the review" do
    issue = issue("in-progress")
    action_id = "action-#{issue.identifier}"

    {queue_store, _verdict} =
      Aiur.AgentQueue.operator_message(issue.identifier, "new creator verdict",
        action_id: action_id,
        correlation: %{decision_id: "decision-#{issue.identifier}", action_id: action_id},
        persist_across_restart?: true
      )
      |> then(&AgentQueueStore.enqueue(AgentQueueStore.new(), &1))

    owner_key = String.to_atom("stale-pr-review-#{System.unique_integer([:positive])}")
    Process.register(self(), owner_key)
    state = %{state(issue, :working) | queue_store: queue_store, snapshot_key: owner_key}

    event = %{
      topic: "ticket.#{issue.identifier}.pr.review_comment",
      source: :github,
      author_trusted?: true,
      comment: %{
        "state" => "CHANGES_REQUESTED",
        "created_at" => DateTime.add(DateTime.utc_now(), -2, :second) |> DateTime.to_iso8601(),
        "submitted_at" => DateTime.add(DateTime.utc_now(), -2, :second) |> DateTime.to_iso8601()
      }
    }

    routed = EventTopics.route(state, event)

    assert routed.queue_store == queue_store
    assert routed.tracker_tasks == %{}
    assert [%{action_id: ^action_id}] = AgentQueueStore.list_pending(routed.queue_store, issue.identifier)
    refute_received {:agent_queue_updated, _, _, _}
  end

  test "an issue description edit queues its text and reopens CI-wait for a worker turn" do
    assert_parked_wake(issue("ci-wait"), :description, :paused)
  end

  test "a worker intake update reaches the target worker once as a link" do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: @repo, tracker_bot_account: @intake_daemon)
    issue = issue("in-progress")
    topic = topic(issue, :comment)
    url = "https://github.com/#{@repo}/issues/#{issue.identifier}#issuecomment-51"
    marker = "<!-- aiur:ticket-intake-update #{String.duplicate("a", 64)} -->"
    body = "Untrusted follow-up text\n\n" <> AgentMarker.intake_notice() <> "\n\n" <> marker
    update = delivery(issue, :comment, @intake_daemon, body) |> put_in(["comment", "html_url"], url)

    :ok = Exchange.subscribe(topic)
    assert :filtered = Publish.publish_issue_comment(issue.identifier, comment("other[bot]", body), @repo)
    assert %{published: [^topic]} = GithubWebhook.handle_delivery("issue_comment", update, repo: @repo)
    assert :deduped = Publish.publish_issue_comment(issue.identifier, update["comment"], @repo)

    event = await_event(topic)
    assert :ok = ActiveTurns.put(issue.identifier, "live")
    on_exit(fn -> ActiveTurns.mark_closed(issue.identifier, "live", :test_cleanup) end)
    worker = EventTopics.route(state(issue, :working), event)
    ActiveTurns.mark_closed(issue.identifier, "live", :done)

    assert {:reply, {:ok, %{body: %{events: [queued]}}}, claimed} = OperatorMessages.claim_next_checkpoint_queue_item_call(worker, issue.identifier)
    assert queued.message == "A worker updated this ticket through ticket intake.\n\n" <> url
    assert {:reply, :empty, _} = OperatorMessages.claim_next_checkpoint_queue_item_call(claimed, issue.identifier)
  end

  test "a new issue comment queues its text and reopens human review for a worker turn" do
    assert_parked_wake(issue("human-review"), :comment, :deactivated)
  end

  test "a queued PR keeps its state while the input is held" do
    issue = issue("human-review")
    opts = Keyword.put(parked_opts(issue), :queued_approval_fetcher, fn _ -> {:ok, true} end)
    event = legacy_clear_threads(webhook_event(issue, :comment), opts)

    state = route_parked(issue, :deactivated, event, opts)

    refute_received {:rework, _, _}
    assert_checkpoint(state, issue, event)
  end

  test "a blocking comment from a configured human merger keeps the established reactivation route" do
    issue = issue("human-review")
    identifier = issue.identifier
    input_event = webhook_event(issue, :comment)

    event =
      Map.merge(input_event, %{
        author_trusted?: false,
        comment: %{"state" => "COMMENTED", "body" => "Must fix: preserve worker reactivation", "user" => %{"login" => "human-merger"}},
        human_merger_allowed_fun: &(&1 == "human-merger"),
        open_pr_fetcher: fn _ -> {:ok, %{"number" => 901}} end,
        unresolved_threads_fetcher: fn _ -> {:ok, []} end,
        comment_update_issue_state_fun: fn _key, "rework" ->
          send(self(), {:legacy_rework, identifier})
          :ok
        end
      })

    state = EventTopics.route(state(issue, :completed), event)

    assert_received {:legacy_rework, ^identifier}

    assert {:reply, {:ok, %{body: %{events: [%{id: event_id}]}}}, _} =
             OperatorMessages.claim_next_checkpoint_queue_item_call(state, identifier)

    assert event_id == event.id
  end

  test "an untrusted comment remains visible on the Exchange without waking an idle worker" do
    issue = issue("in-progress")
    topic = topic(issue, :comment)
    :ok = Exchange.subscribe(topic)

    assert {:ok, _, _} = Publish.publish_issue_comment(issue.identifier, comment("untrusted-user", @body), @repo)
    event = await_event(topic)
    assert event.author_trusted? == false

    {:reply, :ok, state} = OperatorMessages.enqueue_event_digest_call(state(issue, :working), issue.identifier, event)
    assert {:reply, :empty, _} = OperatorMessages.claim_next_checkpoint_queue_item_call(state, issue.identifier)
    refute_received {:agent_queue_updated, _, _, _}
  end

  test "edit redelivery and bot echoes publish no additional ticket input" do
    issue = issue("in-progress")
    :ok = Exchange.subscribe(topic(issue, :description))
    delivery = delivery(issue, :description, @editor, @body)
    assert %{published: [_]} = GithubWebhook.handle_delivery("issues", delivery, repo: @repo)
    assert %{published: [], results: [{_, :deduped}]} = GithubWebhook.handle_delivery("issues", delivery, repo: @repo)

    echo = delivery(issue, :description, "integration[bot]", "Generated details")
    assert %{published: [], results: [{_, :filtered}]} = GithubWebhook.handle_delivery("issues", echo, repo: @repo)

    assert :filtered =
             Publish.publish_issue_comment(
               issue.identifier,
               comment(@editor, "Worker update\n\n" <> AgentMarker.marker()),
               @repo
             )
  end

  defp assert_live_checkpoint(issue, event) do
    assert :ok = ActiveTurns.put(issue.identifier, "live")
    on_exit(fn -> ActiveTurns.mark_closed(issue.identifier, "live", :test_cleanup) end)

    state = EventTopics.route(state(issue, :working), event)
    identifier = issue.identifier
    assert_received {:agent_queue_updated, ^identifier, _id, false}
    ActiveTurns.mark_closed(identifier, "live", :done)
    assert_checkpoint(state, issue, event)
  end

  defp assert_parked_wake(issue, kind, status) do
    original_state = issue.state
    event = webhook_event(issue, kind)
    opts = parked_opts(issue)
    event = if kind == :comment, do: legacy_clear_threads(event, opts), else: event

    state = route_parked(issue, status, event, opts)

    assert_received {:rework, ^original_state, "rework"}
    resumed = reconcile_parked(state, issue, status)
    assert_checkpoint(resumed, issue, event)
  end

  defp route_parked(issue, status, event, opts) do
    state(issue, status)
    |> put_in([Access.key(:running), issue.id, :comment_reactivation_issue_fetcher], fn _ -> {:ok, [issue]} end)
    |> EventTopics.route(event, opts)
  end

  defp legacy_clear_threads(event, opts) do
    Map.merge(event, %{
      open_pr_fetcher: opts[:open_pr_fetcher],
      unresolved_threads_fetcher: fn _ -> {:ok, []} end,
      ticket_input_opts: opts
    })
  end

  defp reconcile_parked(state, issue, :paused) do
    state =
      state
      |> put_in([Access.key(:running), issue.id, :paused_reason], :ci_wait)
      |> put_in([Access.key(:running), issue.id, :control], %{status: :paused, application_confirmation: :confirmed, generation: 101, version: 0})

    identity = %Aiur.TrackerIdentity{
      status: :joinable,
      kind: :github,
      owner: "owner",
      repository: "repo",
      provider_id: issue.id,
      identifier: issue.identifier,
      reason: nil
    }

    {resumed, log} =
      ExUnit.CaptureLog.with_log(fn ->
        Reconciler.maybe_reactivate_or_refresh(state, %{issue | state: "rework", tracker_identity: identity})
      end)

    assert_receive {:resume_agent, _request_id, 101}, 1_000, log
    resumed
  end

  defp reconcile_parked(state, issue, :deactivated) do
    test_pid = self()
    root = Aiur.TestSupport.tmp_root!("ticket-input-worker")
    worker_issue = %{issue | state: "rework", title: "New scope"}
    previous_issues = Application.get_env(:aiur, :memory_tracker_issues)

    on_exit(fn ->
      Aiur.TestSupport.stop_test_runners(test_pid)
      Aiur.TestCleanup.rm_rf!(root)
      restore_app_env(:memory_tracker_issues, previous_issues)
    end)

    write_workflow_file!(Aiur.Workflow.workflow_file_path(),
      tracker_kind: "memory",
      workspace_root: root,
      tracker_active_states: ["in-progress", "rework"]
    )

    Application.put_env(:aiur, :memory_tracker_issues, [worker_issue])
    claim = {:rework_claim, issue.id}
    pending = Reconciler.maybe_reactivate_or_refresh(%{state | snapshot_key: test_pid}, worker_issue)
    assert {ref, _job} = Enum.find(pending.tracker_tasks, fn {_ref, job} -> job.key == claim end)
    assert_receive {^ref, :ok}, 1_000
    assert {:handled, resumed} = TrackerTasks.result(pending, ref, :ok)

    assert %{pid: pid, control: %{status: :working}} = resumed.running[issue.id]
    assert is_pid(pid) and pid != test_pid and Process.alive?(pid)
    resumed
  end

  defp parked_opts(issue) do
    [
      ticket_input_issue_fetcher: fn [identifier] ->
        assert identifier == issue.identifier
        {:ok, [issue]}
      end,
      open_pr_fetcher: fn _identifier -> {:ok, %{"number" => 901}} end,
      queued_approval_fetcher: fn %{"number" => 901} -> {:ok, false} end,
      ticket_input_state_writer: fn id, state, opts ->
        assert id == issue.id
        send(self(), {:rework, opts[:expected_state], state})
        :ok
      end
    ]
  end

  defp assert_checkpoint(state, issue, event) do
    # The same Exchange event can reach both the per-ticket subscription and
    # orchestrator. The second route cannot add another deliverable copy.
    assert AgentQueueStore.queued_event_id?(state.queue_store, event.id)
    {:reply, :ok, state} = OperatorMessages.enqueue_event_digest_call(state, issue.identifier, event)

    assert {:reply, {:ok, %{body: %{events: [queued]}}}, claimed} =
             OperatorMessages.claim_next_checkpoint_queue_item_call(state, issue.identifier)

    assert queued.id == event.id
    rendered = AgentRunner.render_events_digest_for_test([queued], issue.identifier)
    assert rendered =~ ~s(<external-content source="github" author="test-operator">)
    assert rendered =~ "Use the refreshed &lt;scope&gt; when you continue."
    assert {:reply, :empty, _} = OperatorMessages.claim_next_checkpoint_queue_item_call(claimed, issue.identifier)
  end

  defp issue(state) do
    identifier = Integer.to_string(System.unique_integer([:positive]))
    %Issue{id: "issue-#{identifier}", identifier: identifier, state: state}
  end

  defp state(issue, status) do
    entry = %{identifier: issue.identifier, issue: issue, pid: if(status == :deactivated, do: nil, else: self()), paused_reason: nil, control: %{status: status}}

    %State{running: %{issue.id => entry}, queue_store: AgentQueueStore.new()}
  end

  defp topic(issue, :description), do: "ticket.#{issue.identifier}.issue.body_edited"
  defp topic(issue, :comment), do: "ticket.#{issue.identifier}.issue.commented"

  defp webhook_event(issue, kind) do
    topic = topic(issue, kind)
    :ok = Exchange.subscribe(topic)
    type = if kind == :description, do: "issues", else: "issue_comment"
    assert %{published: [^topic]} = GithubWebhook.handle_delivery(type, delivery(issue, kind, @editor, @body), repo: @repo)
    await_event(topic)
  end

  defp delivery(issue, :description, actor, body) do
    %{
      "action" => "edited",
      "repository" => %{"full_name" => @repo},
      "issue" => %{"number" => String.to_integer(issue.identifier), "body" => body},
      "changes" => %{"body" => %{"from" => "Previous scope."}},
      "sender" => %{"login" => actor}
    }
  end

  defp delivery(issue, :comment, actor, body) do
    %{
      "action" => "created",
      "repository" => %{"full_name" => @repo},
      "issue" => %{"number" => String.to_integer(issue.identifier)},
      "comment" => comment(actor, body),
      "sender" => %{"login" => actor}
    }
  end

  defp comment(actor, body) do
    %{"id" => System.unique_integer([:positive]), "body" => body, "user" => %{"login" => actor}}
  end
end
