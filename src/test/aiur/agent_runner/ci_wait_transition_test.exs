defmodule Aiur.AgentRunner.CiWaitTransitionTest do
  use ExUnit.Case, async: false

  alias Aiur.AgentRunner.ToolExecutor
  alias Aiur.{DecisionStore, Issue}

  defmodule AlertSink do
    def emit_system(topic, opts), do: send(Application.fetch_env!(:aiur, :draft_alert_test_pid), {:alert, topic, opts})
  end

  defmodule DraftCodeHostTracker do
    def code_host, do: __MODULE__
    def fetch_open_pull_request_for_branch(_), do: {:ok, nil}
  end

  test "refuses ci-wait and human-review when the ticket has an open draft PR" do
    issue = %Issue{id: "gid-te-state-draft", identifier: "4316"}
    previous_adapters = Application.fetch_env!(:aiur, :tracker_adapters)

    Application.put_env(:aiur, :tracker_adapters, %{"test" => DraftCodeHostTracker, "linear" => DraftCodeHostTracker})
    on_exit(fn -> Application.put_env(:aiur, :tracker_adapters, previous_adapters) end)

    executor =
      ToolExecutor.build(issue, nil, nil, %{},
        coordination_runner: fn _key, operation, _opts -> operation.() end,
        ci_wait_pr_fetcher: fn "gid-te-state-draft" -> {:ok, %{"number" => 4318, "draft" => true}} end,
        ticket_state_writer: fn _id, _state -> flunk("draft PR must not enter a hand-off state") end
      )

    for state <- ["ci-wait", "human-review"] do
      response = executor.("aiur_set_ticket_state", %{"state" => state})
      error = Jason.decode!(response["output"])["error"]

      assert response["success"] == false
      assert error["reason"] == "draft_pr_cannot_enter_state"
      assert error["state"] == state
      assert error["pull_request"] == 4318
      assert error["message"] =~ "Mark the draft pull request ready"
    end
  end

  test "human-review with no open PR is refused unless a Command is open (#8691)" do
    refused = executor(nil, {:ok, nil}, fn _id, _state -> flunk("no-PR handoff must not write") end, open_commands_fun: fn ["8102"] -> {:ok, []} end)
    response = refused.("aiur_set_ticket_state", %{"state" => "human-review"})
    error = Jason.decode!(response["output"])["error"]

    assert response["success"] == false
    assert error["reason"] == "no_pr_for_human_review"
    assert error["message"] =~ "raise a Command"

    Process.put(:handoff_clock, 100)

    retry = :atomics.new(2, [])

    new_executor = fn ->
      executor(nil, {:ok, nil}, fn _id, _state -> flunk("no-PR handoff must not write") end,
        handoff_command_retry: retry,
        handoff_retry_clock: fn -> Process.get(:handoff_clock) end,
        open_commands_fun: fn _ ->
          send(self(), :store_read)
          {:error, :store_unavailable}
        end
      )
    end

    unavailable = new_executor.()

    response = unavailable.("aiur_set_ticket_state", %{"state" => "human-review"})
    refute response["success"]
    assert %{"reason" => "handoff_commands_unavailable", "retry_after" => 30, "message" => message} = Jason.decode!(response["output"])["error"]
    assert message =~ "retry once"
    assert_received :store_read

    Process.put(:handoff_clock, 110)
    unavailable = new_executor.()
    response = unavailable.("aiur_set_ticket_state", %{"state" => "human-review"})
    assert %{"retry_after" => 20} = Jason.decode!(response["output"])["error"]
    refute_received :store_read

    Process.put(:handoff_clock, 130)
    response = unavailable.("aiur_set_ticket_state", %{"state" => "human-review"})
    assert %{"reason" => "handoff_commands_retry_exhausted"} = Jason.decode!(response["output"])["error"]
    assert_received :store_read

    response = unavailable.("aiur_set_ticket_state", %{"state" => "human-review"})
    assert %{"reason" => "handoff_commands_retry_exhausted"} = Jason.decode!(response["output"])["error"]
    refute_received :store_read

    parent = self()

    allowed =
      executor(nil, {:ok, nil}, fn id, state -> send(parent, {:written, id, state}) && :ok end, open_commands_fun: fn ["8102"] -> {:ok, ["cmd-1"]} end)

    assert allowed.("aiur_set_ticket_state", %{"state" => "human-review"})["success"] == true
    assert_received {:written, "8102", "human-review"}
  end

  @tag :tmp_dir
  test "an accepted optional Command immediately permits review without a PR while its projection is stale", %{tmp_dir: dir} do
    store = start_supervised!({DecisionStore, name: nil, state_dir: dir, filesystem_sync_fun: fn -> :ok end})
    projection = Path.join(dir, "decisions.json")
    File.rm!(projection)
    File.mkdir!(projection)

    for {identifier, labels} <- [{"8730", []}, {"8731", ["creator-facing"]}] do
      issue = %Issue{id: identifier, identifier: identifier, labels: labels, url: "https://github.com/fixture/right-repo/issues/#{identifier}"}

      assert {:ok, %{status: :accepted, decision: %{blocking: false, decision_status: :open, audience: :creator, route_state: nil}}} =
               DecisionStore.request(
                 %{"question" => "Which review option?", "blocking" => false, "audience" => "creator", "options" => [%{"id" => "go", "label" => "Proceed"}]},
                 [ticket: %{identifier: identifier, url: issue.url}, source: %{agent_id: "test-review-agent"}],
                 store
               )

      assert {:projection_stale, _since} = DecisionStore.health(store)

      handoff = fn issue ->
        executor =
          ToolExecutor.build(issue, nil, nil, %{},
            decision_store: store,
            coordination_runner: fn _key, operation, _opts -> operation.() end,
            ci_wait_pr_fetcher: fn ^identifier -> {:ok, nil} end,
            ticket_state_writer: fn ^identifier, "human-review" ->
              send(self(), {:written, identifier})
              :ok
            end
          )

        executor.("aiur_set_ticket_state", %{"state" => "human-review"})
      end

      assert handoff.(%{issue | url: "https://github.com/fixture/wrong-repo/issues/#{identifier}"})["success"] == false
      refute_received {:written, ^identifier}

      response = handoff.(issue)
      assert response["success"], response["output"]
      assert_received {:written, ^identifier}
    end
  end

  test "creator review handoff requires a creator Command for the current issue" do
    issue = %Issue{id: "gid-outcome-gate", identifier: "8129", labels: ["creator-facing"]}
    parent = self()

    executor =
      ToolExecutor.build(issue, nil, nil, %{},
        coordination_runner: fn _key, operation, _opts -> operation.() end,
        ci_wait_pr_fetcher: fn "gid-outcome-gate" -> {:ok, nil} end,
        outcome_decisions_fun: fn -> [] end,
        ticket_state_writer: fn id, state ->
          send(parent, {:state_write, id, state})
          :ok
        end
      )

    response = executor.("aiur_set_ticket_state", %{"state" => "human-review"})

    assert response["success"] == false
    assert Jason.decode!(response["output"])["error"]["reason"] =~ "missing_actionable_creator_command"
    refute_received {:state_write, _, _}
  end

  test "a draft PR blocked from outside the ticket may go to human-review with its reason" do
    # A worker whose stop rule or gate is blocked from outside the ticket opens a
    # draft PR and hands it to a reviewer instead of looping into agent:error.
    # The reason is required, reaches the reviewer as an alert, and never opens
    # ci-wait, which would let the draft wait for checks as if it were done.
    issue = %Issue{id: "gid-te-state-draft-blocked", identifier: "repo#4317"}
    previous_adapters = Application.fetch_env!(:aiur, :tracker_adapters)
    previous_signal = Application.fetch_env!(:aiur, :signal)
    Application.put_env(:aiur, :signal, Keyword.put(previous_signal, :alert_sink, AlertSink))
    Application.put_env(:aiur, :draft_alert_test_pid, self())

    on_exit(fn ->
      Application.put_env(:aiur, :signal, previous_signal)
      Application.put_env(:aiur, :tracker_adapters, previous_adapters)
    end)

    Application.put_env(:aiur, :tracker_adapters, %{"test" => DraftCodeHostTracker, "linear" => DraftCodeHostTracker})
    test_pid = self()

    executor =
      ToolExecutor.build(issue, nil, nil, %{},
        coordination_runner: fn _key, operation, _opts -> operation.() end,
        ci_wait_pr_fetcher: fn "gid-te-state-draft-blocked" -> {:ok, %{"number" => 4319, "draft" => true}} end,
        ticket_state_writer: fn id, state ->
          send(test_pid, {:written, id, state})
          :ok
        end
      )

    blocker = "visual gate capture times out on the shared GPU host"

    for {state, reason} <- [{"human-review", "  "}, {"ci-wait", blocker}] do
      response = executor.("aiur_set_ticket_state", %{"state" => state, "outside_blocker" => reason})
      assert Jason.decode!(response["output"])["error"]["reason"] == "draft_pr_cannot_enter_state"
    end

    refute_received {:written, _, _}

    response = executor.("aiur_set_ticket_state", %{"state" => "human-review", "outside_blocker" => blocker})

    assert response["success"] == true
    assert_received {:written, "gid-te-state-draft-blocked", "human-review"}
    assert_received {:alert, "ticket.repo#4317.agent.draft_handoff", opts}
    assert opts[:message] =~ "#4319"
    assert opts[:message] =~ blocker
  end

  describe "#8102 ci-wait requires published work" do
    setup do
      previous_adapters = Application.fetch_env!(:aiur, :tracker_adapters)
      Application.put_env(:aiur, :tracker_adapters, %{"test" => DraftCodeHostTracker, "linear" => DraftCodeHostTracker})
      on_exit(fn -> Application.put_env(:aiur, :tracker_adapters, previous_adapters) end)

      workspace = Path.join(System.tmp_dir!(), "ci-wait-transition-#{System.unique_integer([:positive])}")
      File.mkdir_p!(workspace)
      on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace) end)
      git!(workspace, ["init", "-q"])
      git!(workspace, ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init"])
      %{workspace: workspace, head: String.trim(git!(workspace, ["rev-parse", "HEAD"]))}
    end

    test "refuses ci-wait with no open PR", %{workspace: workspace} do
      assert_unpublished(set_ci_wait(workspace, {:ok, nil}), "no open pull request")
    end

    test "refuses ci-wait with uncommitted work even when a PR is open", %{workspace: workspace, head: head} do
      File.write!(Path.join(workspace, "new.ex"), "untracked")
      assert_unpublished(set_ci_wait(workspace, {:ok, pr(head)}), "uncommitted or untracked")
    end

    test "refuses ci-wait when the PR head is not the local HEAD", %{workspace: workspace} do
      assert_unpublished(set_ci_wait(workspace, {:ok, pr(String.duplicate("a", 40))}), "is not the PR head")
    end

    test "allows ci-wait when the open PR head is the clean local HEAD", %{workspace: workspace, head: head} do
      response = set_ci_wait(workspace, {:ok, pr(head)}, fn _id, "ci-wait" -> :ok end)
      assert response["success"] == true
    end

    test "ignores untracked core dumps during ci-wait and preserves them", %{workspace: workspace, head: head} do
      nested = Path.join(workspace, "browser output")
      File.mkdir!(nested)
      dumps = [Path.join(workspace, "core.196"), Path.join(nested, "core")]
      Enum.each(dumps, &File.write!(&1, "dump"))

      response = set_ci_wait(workspace, {:ok, pr(head)}, fn _id, "ci-wait" -> :ok end)
      assert response["success"] == true
      assert Enum.all?(dumps, &File.exists?/1)

      lookalike = Path.join(workspace, "core.196.ex")
      File.write!(lookalike, "untracked source")
      assert_unpublished(set_ci_wait(workspace, {:ok, pr(head)}), "uncommitted or untracked")

      File.rm!(lookalike)
      git!(workspace, ["add", "--", "core.196"])
      assert_unpublished(set_ci_wait(workspace, {:ok, pr(head)}), "uncommitted or untracked")
    end

    test "both handoffs require Tested head to match the final PR read", %{workspace: workspace, head: head} do
      previous = String.duplicate("a", 40)

      body = fn tested ->
        "## Local tests\n\nPolicy: partial\nTested head: #{tested}\nBase: main @ #{String.duplicate("b", 40)}\nSelection: focused\n- `mix test` -> passed\n"
      end

      parent = self()

      writer = fn id, state ->
        send(parent, {:state_write, id, state})
        :ok
      end

      # The preflight read saw a valid body. The transition sees the new head.
      preflight = Map.put(pr(previous), "body", body.(previous))

      opts = [
        open_pr_fetcher: fn "8102" -> {:ok, preflight} end,
        reviews_fetcher: fn 8102 -> {:ok, []} end,
        pull_request_approval_fetcher: fn 8102 -> {:ok, {previous, nil}} end
      ]

      stale = executor(workspace, {:ok, Map.put(pr(head), "body", body.(previous))}, writer, opts)
      matching = executor(workspace, {:ok, Map.put(pr(head), "body", body.(head))}, writer, opts)

      for state <- ["ci-wait", "human-review"] do
        response = stale.("aiur_set_ticket_state", %{"state" => state})
        error = Jason.decode!(response["output"])["error"]
        refute response["success"]
        assert error["reason"] == "stale_pr_body_evidence"
        assert error["message"] =~ "Tested head #{previous} does not match PR head #{head}"
        assert error["message"] =~ "run `aiur pre-pr`, then hand off without pushing"
        refute_received {:state_write, _, _}

        assert matching.("aiur_set_ticket_state", %{"state" => state})["success"]
        assert_received {:state_write, "8102", ^state}
      end
    end

    test "human-review refuses a new PR head even when its local test evidence is current", %{workspace: workspace, head: head} do
      previous = String.duplicate("a", 40)

      body = fn tested ->
        "## Local tests\n\nPolicy: partial\nTested head: #{tested}\nBase: main @ #{String.duplicate("b", 40)}\nSelection: focused\n- `mix test` -> passed\n\n" <>
          "## Agent review\n\nReviewed head: #{previous}\n"
      end

      preflight = Map.merge(pr(previous), %{"body" => body.(previous), "user" => %{"login" => "worker"}})
      current = Map.merge(pr(head), %{"body" => body.(head), "user" => %{"login" => "worker"}})
      review = %{"commit_id" => previous, "state" => "COMMENTED", "body" => "Agent review at #{previous}", "user" => %{"login" => "worker"}}

      opts = [
        agent_review: %{always_human_paths: []},
        open_pr_fetcher: fn "8102" -> {:ok, preflight} end,
        changed_paths_fetcher: fn 8102 -> {:ok, ["lib/test.ex"]} end,
        reviews_fetcher: fn 8102 -> {:ok, [review]} end,
        pull_request_approval_fetcher: fn 8102 -> {:ok, {previous, nil}} end,
        arm_auto_merge: fn _, _, _ -> flunk("must not arm after a refused handoff") end
      ]

      executor = executor(workspace, {:ok, current}, fn _, _ -> flunk("must not write after head changed") end, opts)
      response = executor.("aiur_set_ticket_state", %{"state" => "human-review"})

      refute response["success"]
      assert %{"reason" => "agent_review_evidence_missing", "message" => message} = Jason.decode!(response["output"])["error"]
      assert message =~ "PR head or body changed"
    end

    test "refuses human-review with no PR and no Command (#8691)", %{workspace: workspace} do
      response = executor(workspace, {:ok, nil}, fn _id, _state -> flunk("must not write") end, open_commands_fun: fn _ -> {:ok, []} end).("aiur_set_ticket_state", %{"state" => "human-review"})
      refute response["success"]
    end

    test "agent-reviewed drafts become ready before the handoff and auto-merge", %{workspace: workspace, head: head} do
      for state <- ["ci-wait", "human-review"] do
        executor = agent_reviewed_draft(workspace, head, %{"isDraft" => false, "headRefOid" => head})
        assert executor.("aiur_set_ticket_state", %{"state" => state})["success"]

        for expected <- [:marked_ready, {:state_write, state}, {:armed, head}] do
          assert_received {:handoff_event, event}
          assert event == expected
        end
      end
    end

    test "a failed ready write returns a retry reason without handing off or arming", %{workspace: workspace, head: head} do
      executor = agent_reviewed_draft(workspace, head, %{"isDraft" => true, "headRefOid" => head})
      response = executor.("aiur_set_ticket_state", %{"state" => "ci-wait"})

      refute response["success"]
      assert %{"reason" => "agent_review_mark_ready_failed", "message" => message} = Jason.decode!(response["output"])["error"]
      assert message =~ "Retry the handoff"
      assert_received {:handoff_event, :marked_ready}
      refute_received {:handoff_event, _}
    end

    test "a draft handed to a human for an outside blocker stays unarmed even with agent review", %{workspace: workspace, head: head} do
      executor = agent_reviewed_draft(workspace, head, %{"isDraft" => false, "headRefOid" => head})
      response = executor.("aiur_set_ticket_state", %{"state" => "human-review", "outside_blocker" => "An upstream PR must land first"})

      assert response["success"]
      assert_received {:handoff_event, {:state_write, "human-review"}}
      refute_received {:handoff_event, _}
    end

    test "a draft handoff without a confirmed ownership claim leaves the PR untouched", %{workspace: workspace, head: head} do
      fence = start_supervised!({Aiur.Ownership.Fence, name: nil})

      executor =
        agent_reviewed_draft(workspace, head, %{"isDraft" => false, "headRefOid" => head},
          ownership_enabled: true,
          ownership_fence_opts: [server: fence]
        )

      response = executor.("aiur_set_ticket_state", %{"state" => "ci-wait"})

      refute response["success"]
      assert %{"reason" => "agent_review_mark_ready_failed", "message" => message} = Jason.decode!(response["output"])["error"]
      assert message =~ "no_registration"
      assert message =~ "Retry the handoff"
      refute_received {:handoff_event, _}
    end
  end

  defp agent_reviewed_draft(workspace, head, ready_response, opts \\ []) do
    pr =
      Map.merge(pr(head), %{
        "body" => "## Agent review\n\nReviewed head: #{head}\n",
        "draft" => true,
        "node_id" => "PR_8102",
        "user" => %{"login" => "worker"}
      })

    review = %{"commit_id" => head, "state" => "COMMENTED", "body" => "Agent review at #{head}", "user" => %{"login" => "worker"}}

    request = fn %{method: :post, body: %{"query" => query, "variables" => variables}} ->
      case variables do
        %{"id" => "PR_8102", "head" => ^head} ->
          assert query =~ "enablePullRequestAutoMerge"
          send(self(), {:handoff_event, {:armed, head}})
          graphql_response("enablePullRequestAutoMerge", %{"number" => 8102})

        %{"id" => "PR_8102"} ->
          assert query =~ "markPullRequestReadyForReview"
          send(self(), {:handoff_event, :marked_ready})
          graphql_response("markPullRequestReadyForReview", ready_response)
      end
    end

    writer = fn "8102", state ->
      send(self(), {:handoff_event, {:state_write, state}})
      :ok
    end

    defaults = [
      agent_review: %{always_human_paths: []},
      open_pr_fetcher: fn "8102" -> {:ok, pr} end,
      pull_request_fetcher: fn 8102 -> {:ok, pr} end,
      changed_paths_fetcher: fn 8102 -> {:ok, ["lib/test.ex"]} end,
      reviews_fetcher: fn 8102 -> {:ok, [review]} end,
      pull_request_approval_fetcher: fn 8102 -> {:ok, {head, nil}} end,
      request_fun: request,
      token: "test-token"
    ]

    executor(workspace, {:ok, pr}, writer, Keyword.merge(defaults, opts))
  end

  defp graphql_response(mutation, pr), do: {:ok, %{status: 200, body: %{"data" => %{mutation => %{"pullRequest" => pr}}}}}

  defp pr(head), do: %{"number" => 8102, "draft" => false, "head" => %{"sha" => head}}

  defp set_ci_wait(workspace, fetched, writer \\ fn _id, _state -> flunk("unpublished work must not enter ci-wait") end),
    do: executor(workspace, fetched, writer).("aiur_set_ticket_state", %{"state" => "ci-wait"})

  defp executor(workspace, fetched, writer, opts \\ []) do
    defaults = [
      coordination_runner: fn _key, operation, _opts -> operation.() end,
      ci_wait_pr_fetcher: fn "8102" -> fetched end,
      ticket_state_writer: writer,
      override_handoff_recorder: fn _, _, _, _, _, _ -> :ok end
    ]

    ToolExecutor.build(%Issue{id: "8102", identifier: "8102"}, workspace, nil, %{}, Keyword.merge(defaults, opts))
  end

  defp assert_unpublished(response, why) do
    error = Jason.decode!(response["output"])["error"]
    assert response["success"] == false
    assert error["reason"] == "ci_wait_work_unpublished"
    assert error["message"] =~ why
    assert error["message"] =~ "Commit, push and open the PR"
  end

  defp git!(workspace, args) do
    {out, 0} = System.cmd("git", ["-C", workspace | args], stderr_to_stdout: true)
    out
  end
end
