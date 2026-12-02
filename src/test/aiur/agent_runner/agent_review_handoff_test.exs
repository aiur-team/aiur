defmodule Aiur.AgentRunner.AgentReviewHandoffTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentRunner.{AgentReviewHandoff, MergePolicyPrompt, ReworkHandoffGuard}
  alias Aiur.Issue

  @head String.duplicate("c", 40)
  @old String.duplicate("a", 40)
  @base String.duplicate("d", 40)
  @agent %{fix_up_to_priority: 2, always_human_paths: [".github/**"]}

  defp body(reviewed) do
    "## Local tests\n\nPolicy: partial\nTested head: #{@head}\nBase: main @ #{@base}\nSelection: focused\n- `mix test` -> passed\n\n" <>
      "## Agent review\n\nReviewed head: #{reviewed}\nSkill: ce-code-review\nReview: https://example.test/r/1\n"
  end

  defp pr(reviewed), do: %{"number" => 91, "node_id" => "PR_91", "user" => %{"login" => "worker"}, "body" => body(reviewed), "head" => %{"sha" => @head}}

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

  defp write(opts) do
    test_pid = self()

    ReworkHandoffGuard.write(issue(), "gid-8555", "ci-wait", nil, nil, opts, fn _id, state ->
      send(test_pid, {:written, state})
      :ok
    end)
  end

  test "a handoff with current-head evidence is written and Aiur arms auto-merge at that head" do
    assert {:ok, _} = write(opts(pr(@head), [review(@head)]))
    assert_received {:written, "ci-wait"}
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

  test "an always-human path keeps the human gate: no evidence needed and nothing is armed" do
    assert {:ok, :skip} = AgentReviewHandoff.check(issue(), "ci-wait", opts(pr(@old), [], changed_paths_fetcher: fn 91 -> {:ok, [".github/workflows/ci.yml"]} end))
  end

  test "a current-head CHANGES_REQUESTED review is never armed over" do
    assert {:ok, :skip} = AgentReviewHandoff.check(issue(), "human-review", opts(pr(@head), [review(@head), review(@head, "human", "CHANGES_REQUESTED")]))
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

    AgentReviewHandoff.arm({:arm, Map.delete(pr(@head), "node_id")}, issue(), alert_fun: alert)
    assert_received {:alert, "ticket.8555.agent.attention.agent_review_unarmed", _}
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
