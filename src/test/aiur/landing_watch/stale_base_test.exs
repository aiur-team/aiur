defmodule Aiur.LandingWatch.StaleBaseTest do
  use ExUnit.Case, async: true

  alias Aiur.Events.GithubCIPoller.{Recovery, StaleBase}
  alias Aiur.LandingWatch
  alias Aiur.LandingWatch.Journal

  @head String.duplicate("a", 40)
  @base String.duplicate("b", 40)
  @old String.duplicate("c", 40)
  @run_url "https://github.com/owner/repo/actions/runs/99/job/10"
  @failed %{name: "ci gate", kind: "check_run", result: "failure", url: @run_url}
  @now 1_000_000

  setup do
    root = Aiur.TestSupport.tmp_root!("landing-stale-base")
    {:ok, opts: [journal_path: Path.join(root, "landing.json"), ci_recovery_path: Path.join(root, "recovery.json")]}
  end

  test "approved red CI refreshes once at the exact green base under the shared requeue cap", %{opts: opts} do
    observation = observation()
    opts = recovery_opts(opts)
    for _ <- 1..4, do: assert(:ok = Journal.reserve_merge_group_requeue(@now, opts))

    assert :ok = LandingWatch.process(observation, opts)
    refute_received {:update, _, _}
    refute_received :rework

    opts = Keyword.put(opts, :now_ms, @now + 15 * 60_000)
    assert :ok = LandingWatch.process(observation, opts)
    assert_received {:update, 17, @head}

    assert :ok = LandingWatch.process(observation, opts)
    refute_received {:update, _, _}
    refute_received :rework

    {:ok, state} = Journal.state(opts)
    assert length(state["merge_group_requeues"]) == 1
  end

  test "an ambiguous update response spends one slot and holds the same head and base", %{opts: opts} do
    opts =
      recovery_opts(opts)
      |> Keyword.put(:update_branch_fun, fn _, _, _ -> send(self(), :attempted) && {:error, :timeout} end)

    assert {:error, :timeout} = LandingWatch.process(observation(), opts)
    assert_received :attempted
    assert :ok = LandingWatch.process(observation(), opts)
    refute_received :attempted
    refute_received :rework
  end

  test "the CI poller leaves a proven stale approved failure to landing watch", %{opts: opts} do
    issue = %{id: "17", identifier: "17"}
    opts = recovery_opts(opts)

    result = %{
      decision: :failed,
      pr_number: 17,
      head_sha: @head,
      base_sha: @base,
      draft?: false,
      merge_queue_entry: nil,
      review_decision: "APPROVED",
      approved_review_head_sha: @head,
      failures: [@failed]
    }

    assert %{decision: :pending, recovery: "approved_stale_base"} = Recovery.recover(issue, result, opts)
    refute_received :rework
  end

  test "green on another SHA, missing checks, or the same run base cannot authorize refresh", %{opts: opts} do
    opts = recovery_opts(opts)
    assert StaleBase.proven?(observation(), [@failed], opts)

    for evidence <- [history(@old, "success"), history(@base, "skipped"), history(@base, "failure")] do
      refute StaleBase.proven?(observation(), [@failed], Keyword.put(opts, :main_history_fun, fn -> evidence end))
    end

    current = fn "/actions/runs/99", _ -> {:ok, workflow(@base)} end
    refute StaleBase.proven?(observation(), [@failed], Keyword.put(opts, :stale_base_read_fun, current))
  end

  defp recovery_opts(opts) do
    Keyword.merge(opts,
      base_branch: "main",
      main_history_fun: fn -> history(@base, "success") end,
      stale_base_read_fun: fn
        "/actions/runs/99", _ -> {:ok, workflow(@old)}
        "/compare/" <> @old <> "..." <> @base <> "?per_page=1", _ -> {:ok, %{"status" => "ahead"}}
      end,
      approved_fun: fn _, _ -> {:ok, true} end,
      required_checks_snapshot: {:ok, [%{name: "ci gate", app_id: nil}]},
      ci_status_fun: fn @head, _ ->
        run = %{"name" => "ci gate", "status" => "completed", "conclusion" => "failure", "details_url" => @run_url}
        optional = %{"name" => "pr body", "status" => "completed", "conclusion" => "failure"}
        {:ok, %{check_runs: [run, optional], commit_status: %{"state" => "success", "statuses" => []}}}
      end,
      agent_review: nil,
      now_ms: @now,
      ticket_state_fun: fn "17", _ -> {:ok, "ci-wait"} end,
      worker_live_fun: fn "17" -> false end,
      update_observe_fun: fn 17, _ ->
        {:ok, %{"state" => "OPEN", "headRefOid" => @head, "baseRefName" => "main", "baseRefOid" => @base, "isDraft" => false, "mergeQueueEntry" => nil, "reviewDecision" => "APPROVED"}}
      end,
      update_branch_fun: fn number, head, _ -> send(self(), {:update, number, head}) && {:ok, %{}} end,
      rework_fun: fn _, _, _ -> send(self(), :rework) && :ok end
    )
  end

  defp workflow(base), do: %{"event" => "pull_request", "head_sha" => @head, "pull_requests" => [%{"number" => 17, "base" => %{"ref" => "main", "sha" => base}}]}
  defp history(sha, result), do: [%{sha: sha, failed_workflow: false, checks: [%{name: "ci gate", conclusion: result}]}]

  defp observation do
    %{
      number: 17,
      state: "OPEN",
      draft?: false,
      base: "main",
      base_oid: @base,
      head: @head,
      mergeable: "MERGEABLE",
      merge_state_status: "BLOCKED",
      merge_queue_entry: nil,
      auto_merge_request: %{},
      raw: %{"reviewDecision" => "APPROVED", "headRefOid" => @head, "reviews" => %{"nodes" => [%{"commit" => %{"oid" => @head}}]}},
      rest: %{"head" => %{"ref" => "aiur/17-work", "repo" => %{"full_name" => "owner/repo"}}, "base" => %{"repo" => %{"full_name" => "owner/repo"}}}
    }
  end
end
