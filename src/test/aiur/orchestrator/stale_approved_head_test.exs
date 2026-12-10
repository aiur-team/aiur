defmodule Aiur.Orchestrator.StaleApprovedHeadTest do
  use Aiur.TestSupport

  alias Aiur.Events.Exchange
  alias Aiur.Orchestrator.{StaleApprovedHead, State}

  setup do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    :ok
  end

  test "changed approved contribution disables auto-merge and alerts with the changed path" do
    ticket = "stale-approved-push-#{System.unique_integer([:positive])}"
    topic = "ticket.#{ticket}.agent.attention.stale_approved_pr_head"
    :ok = Exchange.subscribe(topic)
    on_exit(fn -> Exchange.unsubscribe(topic) end)
    parent = self()
    opts = opts(parent, {:changed, %{reason: :contribution_changed, hunks: [%{file: "lib/new.ex"}]}})

    assert :ok = StaleApprovedHead.reconcile(ticket, 77, opts)
    assert_received {:graphql, "AiurStaleApprovedHead", %{"number" => 77}}
    assert_received {:graphql, "AiurLandingWithdrawal", %{"number" => 77}}
    assert_received {:graphql, "AiurDisableAutoMerge", %{"id" => "PR_77"}}
    assert_received {:graphql, "AiurDequeuePullRequest", %{"id" => "PR_77"}}
    assert_received {:classifier_args, "approved-head", "new-head", 77}

    assert {:event, %{"needs_attention" => true, "reason" => reason, topic: ^topic}} =
             receive_barrier({:event, %{"needs_attention" => true, "reason" => _, topic: ^topic}})

    assert reason =~ "lib/new.ex"
  end

  test "a push to another instance's ticket is not read, withdrawn or alerted (#5803)" do
    path = Workflow.workflow_file_path()
    write_workflow_file_atomic!(path, File.read!(path) <> "\ninstance:\n  ignore:\n    tickets: [4121]\n")
    :ok = Aiur.WorkflowStore.force_reload()
    parent = self()

    assert :ok = StaleApprovedHead.reconcile("4121", 77, opts(parent, {:changed, %{reason: :contribution_changed, hunks: [%{file: "lib/new.ex"}]}}))
    refute_received {:graphql, _, _}
    refute_received {:classifier_args, _, _, _}
  end

  describe "agent review (#8555)" do
    @reviewed String.duplicate("a", 40)
    @pushed String.duplicate("b", 40)
    @reviewed_at "2026-12-01T12:00:00Z"
    @armed_at "2026-12-01T12:01:00Z"
    @pushed_review_at "2026-12-01T12:02:00Z"
    @agent_pr %{
      "reviewDecision" => "REVIEW_REQUIRED",
      "headRefOid" => @pushed,
      "author" => %{"login" => "worker"},
      "autoMergeRequest" => %{"enabledAt" => @armed_at},
      "agentReviews" => %{
        "nodes" => [
          %{"body" => "Agent review at #{@reviewed}\n\nNo findings.", "author" => %{"login" => "worker"}, "commit" => %{"oid" => @reviewed}, "submittedAt" => @reviewed_at},
          # Neither another login's review nor a review naming a different head counts.
          %{"body" => "Agent review at #{@pushed}", "author" => %{"login" => "someone"}, "commit" => %{"oid" => @pushed}},
          %{"body" => "Agent review at #{@reviewed}", "author" => %{"login" => "worker"}, "commit" => %{"oid" => @pushed}}
        ]
      }
    }

    test "a push past the reviewed head disables auto-merge without paging the Executor" do
      ticket = "agent-review-push-#{System.unique_integer([:positive])}"
      topic = "ticket.#{ticket}.agent.attention.stale_approved_pr_head"
      :ok = Exchange.subscribe(topic)
      on_exit(fn -> Exchange.unsubscribe(topic) end)
      parent = self()
      opts = opts(parent, {:changed, %{reason: :contribution_changed, hunks: [%{file: "lib/new.ex"}]}}, @agent_pr) |> Keyword.put(:agent_review?, true)

      assert :ok = StaleApprovedHead.reconcile(ticket, 77, opts)
      assert_received {:classifier_args, @reviewed, @pushed, 77}
      assert_received {:graphql, "AiurDisableAutoMerge", %{"id" => "PR_77"}}
      refute_receive {:event, %{topic: ^topic}}, 50
    end

    test "a body edit naming the pushed head does not keep an unreviewed push armed" do
      parent = self()
      pr = Map.put(@agent_pr, "body", "## Agent review\n\nReviewed head: #{@pushed}\n")
      opts = opts(parent, {:changed, %{reason: :contribution_changed, hunks: []}}, pr) |> Keyword.put(:agent_review?, true)

      assert :ok = StaleApprovedHead.reconcile("42", 77, opts)
      assert_received {:classifier_args, @reviewed, @pushed, 77}
      assert_received {:graphql, "AiurDisableAutoMerge", _}
    end

    test "an approved Aiur agent-reviewed PR disarms on an identical contribution push" do
      write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "aiur-team/aiur")
      pr = Map.merge(@agent_pr, %{"reviewDecision" => "APPROVED", "reviews" => %{"nodes" => [%{"commit" => %{"oid" => @reviewed}}]}})
      opts = opts(self(), :identical, pr) |> Keyword.put(:agent_review?, true)

      assert :ok = StaleApprovedHead.reconcile("42", 77, opts)
      assert_received {:graphql, "AiurDisableAutoMerge", %{"id" => "PR_77"}}
    end

    test "a review submitted after arming cannot carry the old arm to the new Aiur head" do
      write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "aiur-team/aiur")
      reviewed = %{"body" => "Agent review at #{@pushed}", "author" => %{"login" => "worker"}, "commit" => %{"oid" => @pushed}, "submittedAt" => @pushed_review_at}
      pr = update_in(@agent_pr, ["agentReviews", "nodes"], &(&1 ++ [reviewed]))
      verdict = {:changed, %{reason: :contribution_changed, hunks: []}}

      assert :ok = StaleApprovedHead.reconcile("42", 77, opts(self(), verdict, pr) |> Keyword.put(:agent_review?, true))
      assert_received {:graphql, "AiurDisableAutoMerge", %{"id" => "PR_77"}}

      rearmed_pr = put_in(pr, ["autoMergeRequest", "enabledAt"], @pushed_review_at)
      assert :ok = StaleApprovedHead.reconcile("42", 77, opts(self(), verdict, rearmed_pr) |> Keyword.put(:agent_review?, true))
      refute_received {:graphql, "AiurDisableAutoMerge", _}
    end

    test "an armed PR whose head carries the latest agent review stays armed" do
      parent = self()
      reviewed = %{"body" => "Agent review at #{@pushed}", "author" => %{"login" => "worker"}, "commit" => %{"oid" => @pushed}}
      pr = update_in(@agent_pr, ["agentReviews", "nodes"], &(&1 ++ [reviewed]))

      assert :ok = StaleApprovedHead.reconcile("42", 77, opts(parent, :identical, pr) |> Keyword.put(:agent_review?, true))
      refute_received {:classifier_args, _, _, _}
      refute_received {:graphql, "AiurDisableAutoMerge", _}
    end

    test "human review leaves an unapproved armed PR alone" do
      parent = self()
      opts = opts(parent, {:changed, %{reason: :contribution_changed, hunks: []}}, @agent_pr) |> Keyword.put(:agent_review?, false)

      assert :ok = StaleApprovedHead.reconcile("42", 77, opts)
      refute_received {:classifier_args, _, _, _}
      refute_received {:graphql, "AiurDisableAutoMerge", _}
    end
  end

  test "identical contribution does not withdraw auto-merge" do
    parent = self()
    assert :ok = StaleApprovedHead.reconcile("42", 77, opts(parent, :identical))
    assert_received {:graphql, "AiurStaleApprovedHead", _}
    refute_received {:graphql, "AiurLandingWithdrawal", _}
    refute_received {:graphql, "AiurDisableAutoMerge", _}
    assert_received {:classifier_args, "approved-head", "new-head", 77}
  end

  test "a transient approval read failure is retried before the changed head is withdrawn" do
    parent = self()
    base_request = opts(parent, {:changed, %{reason: :contribution_changed, hunks: [%{file: "lib/new.ex"}]}})[:request_fun]
    failures_left = :atomics.new(1, signed: false)
    :atomics.put(failures_left, 1, 1)

    request_fun = fn req ->
      if String.contains?(req.body["query"], "AiurStaleApprovedHead") and :atomics.exchange(failures_left, 1, 0) == 1 do
        send(parent, :approval_read_failed_once)
        {:error, :timeout}
      else
        base_request.(req)
      end
    end

    assert :ok =
             StaleApprovedHead.reconcile(
               "42",
               77,
               opts(parent, {:changed, %{reason: :contribution_changed, hunks: [%{file: "lib/new.ex"}]}})
               |> Keyword.put(:request_fun, request_fun)
               |> Keyword.put(:read_retry_delay_ms, 0)
             )

    assert_received :approval_read_failed_once
    assert_received {:graphql, "AiurStaleApprovedHead", _}
    assert_received {:graphql, "AiurDisableAutoMerge", _}
  end

  test "the orchestrator runs the synchronize reconciliation and alerts when GitHub auth is unavailable" do
    ticket = "stale-approved-handler-#{System.unique_integer([:positive])}"
    topic = "ticket.#{ticket}.agent.attention.landing_withdrawal_failed"
    :ok = Exchange.subscribe(topic)
    on_exit(fn -> Exchange.unsubscribe(topic) end)

    token_cache_key = {Aiur.GitHub.Access.Token, :resolved_token}
    previous_token = System.get_env("GITHUB_TOKEN")
    previous_cached_token = :persistent_term.get(token_cache_key, :unset)
    System.delete_env("GITHUB_TOKEN")
    :persistent_term.erase(token_cache_key)

    on_exit(fn ->
      restore_env("GITHUB_TOKEN", previous_token)

      case previous_cached_token do
        :unset -> :persistent_term.erase(token_cache_key)
        token -> :persistent_term.put(token_cache_key, token)
      end
    end)

    assert {:noreply, %State{}} = Aiur.Orchestrator.handle_info({:github_pr_synchronize, ticket, 77}, %State{})
    assert {:event, %{"needs_attention" => true, "reason" => reason, topic: ^topic}} = receive_barrier({:event, %{"needs_attention" => true, "reason" => _, topic: ^topic}})
    assert reason =~ "missing_github_token"
  end

  defp opts(parent, verdict, pr_fields \\ %{}) do
    request_fun = fn req ->
      query = req.body["query"]
      variables = req.body["variables"]
      [operation] = Regex.run(~r/(?:query|mutation) (\w+)/, query, capture: :all_but_first)
      send(parent, {:graphql, operation, variables})

      data =
        case operation do
          "AiurStaleApprovedHead" ->
            %{
              "repository" => %{
                "pullRequest" =>
                  Map.merge(
                    %{
                      "state" => "OPEN",
                      "headRefOid" => "new-head",
                      "reviewDecision" => "APPROVED",
                      "autoMergeRequest" => %{"enabledAt" => "now"},
                      "reviews" => %{"nodes" => [%{"commit" => %{"oid" => "approved-head"}}]}
                    },
                    pr_fields
                  )
              }
            }

          "AiurLandingWithdrawal" ->
            %{"repository" => %{"pullRequest" => %{"id" => "PR_77", "mergeQueueEntry" => %{"id" => "MQE_1"}, "autoMergeRequest" => %{"enabledAt" => "now"}}}}

          "AiurDequeuePullRequest" ->
            %{"dequeuePullRequest" => %{"mergeQueueEntry" => %{"id" => "MQE_1"}}}

          "AiurDisableAutoMerge" ->
            %{"disablePullRequestAutoMerge" => %{"pullRequest" => %{"id" => "PR_77"}}}
        end

      {:ok, %{status: 200, body: %{"data" => data}}}
    end

    [
      request_fun: request_fun,
      token: "test-token",
      ticket_state_fun: fn _issue, _opts -> {:ok, "in-progress"} end,
      contribution_classifier: fn approved, head, pr, _opts ->
        send(parent, {:classifier_args, approved, head, pr})
        verdict
      end
    ]
  end
end
