defmodule Aiur.AgentRunner.HandoffBodyGateTest do
  use Aiur.TestSupport

  alias Aiur.AgentRunner.{ReworkHandoffGuard, TurnCompletion}
  alias Aiur.LocalTestEvidence.Bullets

  @head String.duplicate("c", 40)
  @stale_head String.duplicate("a", 40)
  @base String.duplicate("d", 40)

  defp body(tested, bullet), do: "## Local tests\n\nPolicy: partial\nTested head: #{tested}\nBase: main @ #{@base}\nSelection: focused\n#{bullet}\n"

  test "normalize moves a note after the result and leaves other lines alone" do
    input = "- `mix test` unit only -> pass\n\n## Local tests\n\nPolicy: partial\n- `mix test` unit only -> 3 passed\n- `mix lint` -> ok\n\n## Other\n- `x` note -> y\n"

    assert Bullets.normalize(input) ==
             "- `mix test` unit only -> pass\n\n## Local tests\n\nPolicy: partial\n- `mix test` -> 3 passed (unit only)\n- `mix lint` -> ok\n\n## Other\n- `x` note -> y\n"
  end

  @tag :tmp_dir
  test "a staged body with a note between command and arrow is rewritten before it is applied", %{tmp_dir: tmp_dir} do
    raw = body(@head, "- `mix test` focused -> passed")
    fixed = body(@head, "- `mix test` -> passed (focused)")
    path = Path.join([tmp_dir, ".aiur-runtime", "tmp", "pr.md"])
    File.mkdir_p!(Path.dirname(path))
    File.write!(path, raw)
    issue = %Aiur.Issue{id: "gid-7822", identifier: "7822", state: "in-progress"}
    test_pid = self()

    opts = [
      open_pr_fetcher: fn _ -> {:ok, %{"number" => 7900, "body" => body(@stale_head, "- `mix test` -> passed"), "head" => %{"sha" => @head}}} end,
      pull_request_body_updater: fn 7900, applied ->
        send(test_pid, {:applied, applied})
        {:ok, %{}}
      end,
      pull_request_refetcher: fn "7822" -> {:ok, %{"number" => 7900, "body" => fixed, "head" => %{"sha" => @head}}} end
    ]

    assert :allow = ReworkHandoffGuard.evidence_blockers(issue, "ci-wait", tmp_dir, opts)
    assert_receive {:applied, ^fixed}, 100
  end

  test "Aiur handoff requires a passing lint result block for the open PR head" do
    issue = %Aiur.Issue{id: "gid-8537", identifier: "8537", state: "in-progress"}
    base = body(@head, "- `aiur pre-pr` -> passed")

    block = """
    ```text
    --- aiur pre-pr result (paste into the PR body) ---
    Head SHA: #{@head}
    Base SHA: #{@base}
    Result: PASS
    PASS lint-guards
    --- end aiur pre-pr result ---
    ```
    """

    pr = %{"number" => 8537, "head" => %{"sha" => @head}, "base" => %{"repo" => %{"full_name" => "aiur-team/aiur"}}}

    for state <- ["ci-wait", "human-review"],
        invalid <- ["", String.replace(block, "Result: PASS", "Result: FAIL"), String.replace(block, "PASS lint-guards", ""), String.replace(block, @head, @stale_head)] do
      pr = Map.put(pr, "body", base <> "
" <> invalid)
      opts = [open_pr_fetcher: fn "8537" -> {:ok, pr} end]
      assert {:refused, :missing_passing_pre_pr, message} = ReworkHandoffGuard.evidence_blockers(issue, state, nil, opts)
      assert message =~ "Run `aiur pre-pr`"
      assert {:error, {:missing_passing_pre_pr, _message}} = ReworkHandoffGuard.verify_tested_head(pr, "8537", state)
    end

    pr = Map.put(pr, "body", base <> "
" <> block)
    opts = [open_pr_fetcher: fn "8537" -> {:ok, pr} end]
    assert :allow = ReworkHandoffGuard.evidence_blockers(issue, "ci-wait", nil, opts)
    assert :ok = ReworkHandoffGuard.verify_tested_head(pr, "8537", "human-review")
  end

  # A refused bound that kept the ticket active was redispatched within a minute
  # and looped no-op turns for hours, holding a slot; agent:error frees it.
  test "a no-op bound refused by the PR body check ends the ticket in error, not review or in-progress" do
    identifier = "7822-noop-#{System.unique_integer([:positive])}"
    use_memory_tracker!(self())
    issue = %Aiur.Issue{id: "gid-#{identifier}", identifier: identifier, state: "in-progress", labels: ["agent:in-progress"]}
    Application.put_env(:aiur, :memory_tracker_issues, [issue])
    progress = %{consecutive_noops: 3}

    context = %{
      workspace: nil,
      worker_host: nil,
      turn_number: 3,
      opts: [open_pr_fetcher: fn _ -> {:ok, %{"number" => 7901, "body" => body(@stale_head, "- `mix test` -> passed"), "head" => %{"sha" => @head}}} end]
    }

    assert {:completed, %Aiur.Issue{state: "error"}} =
             TurnCompletion.complete_noop_bound_without_handoff(context, issue, progress, %{workspace: {:unavailable, :test}}, 3)

    assert_received {:memory_tracker_state_update, ^identifier, "error"}
    refute_received {:memory_tracker_state_update, ^identifier, "human-review"}
  end

  # Open-Games #286/#302/#310: a refused body at the no-op bound crashed the run
  # (CaseClauseError), burned all three retries and released the claim.
  test "a no-op bound whose pushed-rework handoff is refused ends in error instead of crashing" do
    identifier = "7822-bound-#{System.unique_integer([:positive])}"
    use_memory_tracker!(self())
    issue = %Aiur.Issue{id: "gid-#{identifier}", identifier: identifier, state: "in-progress", labels: ["agent:in-progress"]}
    Application.put_env(:aiur, :memory_tracker_issues, [issue])
    pr = %{"number" => 7902, "body" => body(@stale_head, "- `mix test` -> passed"), "head" => %{"sha" => @head}}

    context = %{
      workspace: nil,
      worker_host: nil,
      turn_number: 5,
      max_turns: 12,
      opts: [
        rework_head_sha: @stale_head,
        open_pr_fetcher: fn _ -> {:ok, pr} end,
        reviews_fetcher: fn 7902 -> {:ok, []} end,
        pull_request_approval_fetcher: fn 7902 -> {:error, :not_found} end,
        commit_ci_status_fetcher: fn @head -> {:ok, %{check_runs: [%{"status" => "completed"}], commit_status: %{}}} end
      ]
    }

    assert {:error, {:rework_handoff_evidence_refused, :stale_pr_body_evidence, _message}} = TurnCompletion.noop_handoff(context, issue)

    assert {:completed, %Aiur.Issue{state: "error"}} =
             TurnCompletion.stop_on_noop_bound(context, issue, %{consecutive_noops: 3}, %{workspace: {:unavailable, :test}}, 3)

    assert_received {:memory_tracker_state_update, ^identifier, "error"}
    refute_received {:memory_tracker_state_update, ^identifier, "human-review"}
  end

  for {status, expected} <- [{"in_progress", "ci-wait"}, {"completed", "error"}] do
    # Settled CI keeps the old stop: stale body evidence refuses the handoff.
    test "a no-op bound with #{status} CI at the open PR head ends in #{expected} (#8740)" do
      identifier = "8740-#{unquote(status)}-#{System.unique_integer([:positive])}"
      use_memory_tracker!(self())
      issue = %Aiur.Issue{id: "gid-#{identifier}", identifier: identifier, state: "in-progress", labels: ["agent:in-progress"]}
      Application.put_env(:aiur, :memory_tracker_issues, [issue])
      pr = %{"number" => 8740, "body" => body(@stale_head, "- `mix test` -> passed"), "head" => %{"sha" => @head}}
      runs = [%{"status" => unquote(status)}]

      context = %{
        workspace: nil,
        worker_host: nil,
        turn_number: 3,
        max_turns: 12,
        opts: [open_pr_fetcher: fn _ -> {:ok, pr} end, commit_ci_status_fetcher: fn @head -> {:ok, %{check_runs: runs, commit_status: %{}}} end]
      }

      expected = unquote(expected)

      assert {:completed, %Aiur.Issue{state: ^expected}} =
               TurnCompletion.complete_noop_bound_without_handoff(context, issue, %{consecutive_noops: 3}, %{workspace: {:unavailable, :test}}, 3)

      assert_received {:memory_tracker_state_update, ^identifier, ^expected}
    end
  end

  test "a no-op bound with an open draft PR ends in rework with an explanatory comment (#8743)" do
    identifier = "8743-#{System.unique_integer([:positive])}"
    use_memory_tracker!(self())
    issue = %Aiur.Issue{id: "gid-#{identifier}", identifier: identifier, state: "in-progress", labels: ["agent:in-progress"]}
    Application.put_env(:aiur, :memory_tracker_issues, [issue])
    pr = %{"number" => 8743, "draft" => true, "body" => body(@stale_head, "- `mix test` -> passed"), "head" => %{"sha" => @head}}

    context = %{
      workspace: nil,
      worker_host: nil,
      turn_number: 3,
      max_turns: 12,
      opts: [open_pr_fetcher: fn _ -> {:ok, pr} end, commit_ci_status_fetcher: fn @head -> {:ok, %{check_runs: [%{"status" => "completed"}], commit_status: %{}}} end]
    }

    assert {:completed, %Aiur.Issue{state: "rework"}} =
             TurnCompletion.complete_noop_bound_without_handoff(context, issue, %{consecutive_noops: 3}, %{workspace: {:unavailable, :test}}, 3)

    assert_received {:memory_tracker_state_update, ^identifier, "rework"}
    assert_received {:memory_tracker_comment, _issue_id, comment}
    assert comment =~ "mark the PR ready"
  end

  defp use_memory_tracker!(recipient) do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(),
      tracker_kind: "memory",
      tracker_active_states: ["todo", "in-progress", "rework"]
    )

    Aiur.WorkflowStore.force_reload()
    Process.put(:memory_tracker_recipient, recipient)
  end
end
