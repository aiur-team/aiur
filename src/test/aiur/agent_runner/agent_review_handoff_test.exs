defmodule Aiur.AgentRunner.AgentReviewHandoffTest do
  use Aiur.TestSupport

  alias Aiur.AgentRunner.{AgentReviewHandoff, MergePolicyPrompt, ReworkHandoffGuard}
  alias Aiur.GitHub.Config
  alias Aiur.{Issue, LandingWatch}
  alias Aiur.LandingWatch.Journal

  @head String.duplicate("c", 40)
  @old String.duplicate("a", 40)
  @base String.duplicate("d", 40)
  @agent %{fix_up_to_priority: 2, always_human_paths: [".github/**"]}

  defp body(reviewed) do
    "## Local tests\n\nPolicy: partial\nTested head: #{@head}\nBase: main @ #{@base}\nSelection: focused\n- `mix test` -> passed\n\n" <>
      "## Agent review\n\nReviewed head: #{reviewed}\nSkill: ce-code-review\nReview: https://example.test/r/1\n"
  end

  defp pr(reviewed), do: %{"number" => 91, "node_id" => "PR_91", "user" => %{"login" => "worker"}, "body" => body(reviewed), "head" => %{"sha" => @head}}

  defp aiur_pr(head, reviewed, receipt) do
    pr(reviewed)
    |> Map.put("base", %{"repo" => %{"full_name" => "aiur-team/aiur"}})
    |> put_in(["head", "sha"], head)
    |> update_in(["body"], &String.replace(&1, "Tested head: #{@head}", "Tested head: #{head}"))
    |> update_in(["body"], &(&1 <> "\n" <> receipt))
  end

  defp passing_receipt(head) do
    """
    --- aiur pre-pr result ---
    Head SHA: #{head}
    PASS lint-guards
    Result: PASS (full CI suite not run)
    --- end aiur pre-pr result ---
    """
  end

  defp review(sha, login \\ "worker", state \\ "COMMENTED"),
    do: %{"commit_id" => sha, "state" => state, "user" => %{"login" => login}, "body" => "Agent review at #{sha}\n\n1. P2 lib/a.ex:3 fixed"}

  defp opts(pr, reviews, extra \\ []) do
    test_pid = self()

    extra ++
      [
        agent_review: @agent,
        open_pr_fetcher: fn _ -> {:ok, pr} end,
        changed_paths_fetcher: fn 91 -> {:ok, ["lib/a.ex"]} end,
        reviews_fetcher: fn 91 -> {:ok, reviews} end,
        pr_issue_comments_fetcher: fn _ -> {:ok, []} end,
        pull_request_fetcher: fn _ -> {:ok, %{"mergeable_state" => "clean"}} end,
        arm_auto_merge: fn id, head, _opts ->
          send(test_pid, {:armed, id, head})
          :ok
        end
      ]
  end

  defp issue, do: %Issue{id: "gid-8555", identifier: "8555", state: "in-progress"}

  defp write(opts, target \\ "ci-wait") do
    test_pid = self()

    ReworkHandoffGuard.write(issue(), "gid-8555", target, nil, nil, opts, fn _id, state, _review ->
      send(test_pid, {:written, state})
      :ok
    end)
  end

  test "a handoff with current-head evidence is written and Aiur arms auto-merge at that head" do
    assert {:ok, _} = write(opts(aiur_pr(@head, @head, passing_receipt(@head)), [review(@head)]))
    assert_received {:written, "ci-wait"}
    assert_received {:armed, "PR_91", @head}
  end

  test "a current-head agent review posted under the configured daemon actor is trusted" do
    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo",
      tracker_bot_account: "worker",
      tracker_github_app_account: "aiur-publication[bot]"
    )

    daemon_actor = Config.daemon_account()
    assert daemon_actor == "aiur-publication[bot]"

    daemon_review =
      review(@head, daemon_actor)

    assert {:ok, _} = write(opts(aiur_pr(@head, @head, passing_receipt(@head)), [daemon_review]))
    assert_received {:written, "ci-wait"}
    assert_received {:armed, "PR_91", @head}
  end

  test "after a push, re-arming requires both a passing lint receipt and review for the new head" do
    old_receipt = passing_receipt(@old)
    old_opts = opts(aiur_pr(@old, @old, old_receipt), [review(@old)])
    assert {:ok, _} = write(old_opts)
    assert_received {:armed, "PR_91", @old}

    # Check the arming snapshot directly so the earlier, independent handoff check cannot mask a regression.
    new_receipt = passing_receipt(@head)

    for receipt <- ["", old_receipt, String.replace(new_receipt, "PASS lint-guards", "FAIL lint-guards"), String.replace(new_receipt, "Result: PASS", "Result: FAIL")] do
      assert {:refused, :missing_passing_pre_pr, message} = AgentReviewHandoff.check(issue(), "ci-wait", opts(aiur_pr(@head, @head, receipt), [review(@head)]))
      assert message =~ "aiur pre-pr"
      assert message =~ @head
    end

    new_pr = aiur_pr(@head, @head, new_receipt)
    assert {:refused, :agent_review_evidence_missing, _} = AgentReviewHandoff.check(issue(), "ci-wait", opts(new_pr, [review(@old)]))
    refute_received {:armed, _, _}

    assert {:ok, _} = write(opts(new_pr, [review(@old), review(@head)]))
    assert_received {:armed, "PR_91", @head}
  end

  test "a stale Reviewed head or a missing review comment refuses the handoff" do
    assert {:error, {:agent_review_evidence_missing, message}} = write(opts(pr(@old), [review(@head)]))
    assert message =~ "Reviewed head"
    assert message =~ @head

    assert {:error, {:agent_review_evidence_missing, message}} = write(opts(pr(@head), [review(@old)]))
    assert message =~ "Agent review at #{@head}"

    # Another login's comment is not the worker's review.
    assert {:error, {:agent_review_evidence_missing, _}} = write(opts(pr(@head), [review(@head, "someone")]))
    refute_received {:written, _}
    refute_received {:armed, _, _}
  end

  test "human-review requires a submitted review comment with the exact first line" do
    for invalid <- [
          review(@head, "worker", "PENDING"),
          Map.put(review(@head), "body", "Agent review at #{@head}extra")
        ] do
      assert {:error, {:agent_review_evidence_missing, _}} = write(opts(pr(@head), [invalid]), "human-review")
      refute_received {:written, _}
      refute_received {:armed, _, _}
    end
  end

  test "human-review refuses an unreadable PR, changed-file list, or review list" do
    for unavailable <- [
          open_pr_fetcher: fn _ -> {:error, :timeout} end,
          changed_paths_fetcher: fn _ -> {:error, :timeout} end,
          reviews_fetcher: fn _ -> {:error, :timeout} end
        ] do
      options = opts(pr(@head), [review(@head)], [unavailable])

      assert {:error, {:pr_evidence_unavailable, message}} = write(options, "human-review")
      assert message =~ "Retry the handoff"
      refute_received {:written, _}
      refute_received {:armed, _, _}
    end
  end

  test "an always-human path keeps the human gate: no evidence needed and nothing is armed" do
    assert {:ok, {:human, _pr}} = AgentReviewHandoff.check(issue(), "ci-wait", opts(pr(@old), [], changed_paths_fetcher: fn 91 -> {:ok, [".github/workflows/ci.yml"]} end))
  end

  test "a current-head CHANGES_REQUESTED review is never armed over" do
    assert {:ok, {:human, _pr}} = AgentReviewHandoff.check(issue(), "human-review", opts(pr(@head), [review(@head), review(@head, "human", "CHANGES_REQUESTED")]))
  end

  test "a failed arm keeps the handoff and raises one attention" do
    test_pid = self()

    alert = fn topic, message, _opts ->
      send(test_pid, {:alert, topic, message})
      :ok
    end

    opts = opts(pr(@head), [review(@head)], arm_auto_merge: fn _id, _head, _opts -> {:error, :forbidden} end, alert_fun: alert)
    assert {:ok, _} = write(opts)
    assert_received {:written, "ci-wait"}
    assert_received {:alert, "ticket.8555.agent.attention.agent_review_unarmed", message}
    assert message =~ ":forbidden"
    refute_received {:alert, _, _}
  end

  test "a budget-held arm gets one landing retry per head after the reset" do
    now = DateTime.utc_now()
    reset_at = DateTime.add(now, 10, :second)
    reset_ms = DateTime.to_unix(reset_at, :millisecond)
    hold = {:aiur, :locally_held, %{reason: :shared_budget, resource: "graphql", reset_at: reset_at}}
    journal_dir = Path.join(System.tmp_dir!(), "agent-arm-#{System.unique_integer([:positive, :monotonic])}")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(journal_dir) end)

    pr =
      aiur_pr(@head, @head, passing_receipt(@head))
      |> Map.merge(%{"draft" => false, "auto_merge" => nil})
      |> put_in(["base", "ref"], "main")
      |> put_in(["head", "repo"], %{"full_name" => "aiur-team/aiur"})
      |> put_in(["head", "ref"], "aiur/8555-example")

    observation = %{number: 91, state: "OPEN", base: "main", draft?: false, head: @head, rest: pr, raw: %{}, merge_queue_entry: nil, auto_merge_request: nil}
    options = opts(pr, [review(@head)], budget_retry_opts(journal_dir, hold))

    assert {:ok, _} = write(options)
    assert {:ok, _} = write(options)
    assert_received {:held_arm, "PR_91", @head}
    assert_received {:held_arm, "PR_91", @head}
    refute_received {:alert, _, _}
    assert :ok = Journal.retain_current_heads([%{number: 91, head: @old}], options)

    assert :ok = LandingWatch.process(observation, Keyword.put(options, :now_ms, reset_ms - 1))
    refute_received {:retried_arm, _, _}

    retargeted = put_in(pr, ["base", "ref"], "other-base")
    retargeted_opts = Keyword.merge(options, now_ms: reset_ms, open_pr_fetcher: fn _ -> {:ok, retargeted} end)
    assert :ok = LandingWatch.process(observation, retargeted_opts)
    refute_received {:retried_arm, _, _}

    for _ <- 1..2, do: assert(:ok = LandingWatch.process(observation, Keyword.put(options, :now_ms, reset_ms)))
    assert_received {:retried_arm, "PR_91", @head}
    refute_received {:retried_arm, _, _}
  end

  defp budget_retry_opts(journal_dir, hold) do
    [
      journal_path: Path.join(journal_dir, "landing.json"),
      base_branch: "main",
      policy_settings: fn -> {:ok, %{merge_policy: %{}}} end,
      ticket_state_fun: fn "8555", _ -> {:ok, "ci-wait"} end,
      agent_arm_observe_fun: fn 91, _ ->
        {:ok, %{"state" => "OPEN", "headRefOid" => @head, "baseRefName" => "main", "isDraft" => false, "mergeQueueEntry" => nil, "autoMergeRequest" => nil}}
      end,
      review_paths_fun: fn 91, _ -> {:ok, [".github/workflows/ci.yml"]} end,
      alert_fun: fn topic, message, _ -> send(self(), {:alert, topic, message}) && :ok end,
      arm_auto_merge: fn id, sha, options ->
        if options[:agent_review_retry?] do
          send(self(), {:retried_arm, id, sha})
          :ok
        else
          send(self(), {:held_arm, id, sha})
          {:error, hold}
        end
      end
    ]
  end

  test "human reviewer mode checks nothing" do
    assert {:ok, :skip} = AgentReviewHandoff.check(issue(), "ci-wait", opts(pr(@old), []) |> Keyword.put(:agent_review, nil))
    assert {:ok, :skip} = AgentReviewHandoff.check(issue(), "in-progress", opts(pr(@old), []))
  end

  test "the worker prompt names the priority cutoff and the evidence steps" do
    prompt = MergePolicyPrompt.agent_review_instructions(%{fix_up_to_priority: 3, always_human_paths: [".github/**"]})
    assert prompt =~ "top 3 priority levels"
    assert prompt =~ "ce-code-review"
    assert prompt =~ "Agent review at <full-head-SHA>"
    assert prompt =~ "Reviewed head: <full-head-SHA>"
    assert prompt =~ "`.github/**`"
    assert MergePolicyPrompt.agent_review_instructions(nil) == ""
  end
end
