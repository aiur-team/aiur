defmodule Aiur.LandingWatch.ApprovalGuardTest do
  use Aiur.TestSupport

  alias Aiur.LandingWatch
  alias Aiur.LandingWatch.{AgentReviewRecovery, Journal}
  alias Aiur.Tracker.StateTransitions

  # The #8752 shape: approved at @approved, queued, then two commits (@first, @second).
  @approved "b88eb4960c55c7aa56370548539c10a262e34367"
  @first "7125410be877407e66774ab616bcd4dff082ff38"
  @second "03db6acaa5a19377a4b1cf78f8a597e520a6747f"
  @code_change {:changed, %{reason: :contribution_changed, hunks: [%{file: "lib/aiur/orchestrator/dispatcher.ex"}]}}

  setup do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    journal = Path.join(System.tmp_dir!(), "approval-guard-#{System.unique_integer([:positive])}.json")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(journal) end)
    %{journal: journal}
  end

  for head <- [@first, @second] do
    test "a queued approved PR with a code commit at #{head} is withdrawn and returned to review", %{journal: journal} do
      head = unquote(head)

      assert :ok = LandingWatch.process(observation(head), opts(journal, head, @code_change))

      assert_received {:graphql, "AiurDequeuePullRequest"}
      assert_received {:classified, @approved, ^head}
      assert_received {:transition, "8751", "human-review", [writer: :landing_watch, expected_state: "merging"]}
      refute_received :continued
    end
  end

  test "the landing watcher may return a waiting ticket to human review" do
    for state <- ["ci-wait", "merging"] do
      assert StateTransitions.allowed?(state, "human-review", :landing_watch)
    end
  end

  test "an interrupted check runs again on the next poll", %{journal: journal} do
    opts = opts(journal, @first, :identical)
    crash = Keyword.put(opts, :approval_enforce_fun, fn _ticket, _number, _opts -> raise "interrupted" end)

    assert_raise RuntimeError, fn -> LandingWatch.process(observation(@first), crash) end
    assert {:error, :stop} = LandingWatch.process(observation(@first), opts)
    assert_received {:graphql, "AiurStaleApprovedHead"}
  end

  test "a queued agent-reviewed PR returns to rework with a review request", %{journal: journal} do
    review = %{"body" => "Agent review at #{@approved}", "author" => %{"login" => "worker"}, "commit" => %{"oid" => @approved}, "submittedAt" => "2026-12-06T15:20:28Z"}
    pr = %{"reviewDecision" => "REVIEW_REQUIRED", "reviews" => %{"nodes" => []}, "agentReviews" => %{"nodes" => [review]}}
    opts = opts(journal, @second, @code_change, pr) |> Keyword.put(:agent_review?, true)
    observation = observation(@second) |> put_in([:rest, "body"], "## Agent review\n\nReviewed head: #{@approved}\n")

    assert :ok = LandingWatch.process(put_in(observation, [:raw, "reviews", "nodes"], []), opts)

    assert_received {:graphql, "AiurDequeuePullRequest"}
    assert_received {:transition, "8751", "rework", _}
    assert_received {:comment, "8751", message}
    assert message =~ @second

    # The watcher's stale-review recovery shares the claim, so it does not ask twice.
    assert {:ok, :already_claimed} = Journal.claim_alert(8752, @second, "agent-review-request", opts)
  end

  test "a merge from base keeps the approval, and the head is read once", %{journal: journal} do
    opts = opts(journal, @first, :identical)

    assert {:error, :stop} = LandingWatch.process(observation(@first), opts)
    assert_received {:graphql, "AiurStaleApprovedHead"}
    assert_received :continued
    refute_received {:graphql, "AiurDequeuePullRequest"}
    refute_received {:transition, _, _, _}

    assert {:error, :stop} = LandingWatch.process(observation(@first), opts)
    refute_received {:graphql, _}
  end

  test "a human approval is not re-armed after a base update that changed the contribution" do
    arm = fn -> send(self(), :armed) && :ok end
    observation = %{number: 8752, head: @first}

    for {verdict, armed?} <- [{@code_change, false}, {:identical, true}] do
      opts = [approval_carry_classifier: fn @approved, @first, 8752, _ -> verdict end]
      assert :ok = AgentReviewRecovery.restore_human(observation, %{"from" => @approved}, opts, arm)
      if armed?, do: assert_received(:armed), else: refute_received(:armed)
    end
  end

  defp observation(head) do
    %{
      number: 8752,
      head: head,
      state: "OPEN",
      rest: %{"head" => %{"ref" => "aiur/8751-optimistic", "sha" => head}},
      raw: %{"reviewDecision" => "APPROVED", "headRefOid" => head, "reviews" => %{"nodes" => [%{"commit" => %{"oid" => @approved}}]}},
      merge_queue_entry: %{"id" => "Q", "enqueuedAt" => "2026-12-06T15:32:05Z"},
      auto_merge_request: nil
    }
  end

  defp opts(journal, head, verdict, pr_fields \\ %{}) do
    parent = self()

    pr =
      Map.merge(
        %{
          "id" => "PR_8752",
          "state" => "OPEN",
          "headRefOid" => head,
          "reviewDecision" => "APPROVED",
          "author" => %{"login" => "worker"},
          "autoMergeRequest" => nil,
          "mergeQueueEntry" => %{"id" => "Q", "enqueuedAt" => "2026-12-06T15:32:05Z"},
          "reviews" => %{"nodes" => [%{"commit" => %{"oid" => @approved}}]}
        },
        pr_fields
      )

    request_fun = fn req ->
      [operation] = Regex.run(~r/(?:query|mutation) (\w+)/, req.body["query"], capture: :all_but_first)
      send(parent, {:graphql, operation})

      data =
        case operation do
          "AiurDequeuePullRequest" -> %{"dequeuePullRequest" => %{}}
          _ -> %{"repository" => %{"pullRequest" => pr}}
        end

      {:ok, %{status: 200, body: %{"data" => data}, headers: %{}}}
    end

    [
      journal_path: journal,
      token: "test-token",
      request_fun: request_fun,
      agent_review?: false,
      contribution_classifier: fn approved, current, _number, _opts ->
        send(parent, {:classified, approved, current})
        verdict
      end,
      ticket_state_fun: fn _issue, _opts -> {:ok, "merging"} end,
      transition_fun: fn issue, state, options ->
        send(parent, {:transition, issue, state, options})
        :ok
      end,
      comment_fun: fn issue, message ->
        send(parent, {:comment, issue, message})
        :ok
      end,
      # Stops the poll after the guard; reached only when the approval stands.
      retry_arm_fun: fn _observation, _opts ->
        send(parent, :continued)
        {:error, :stop}
      end
    ]
  end
end
