defmodule Aiur.LandingWatch.MergeQueueHeadTest do
  use ExUnit.Case, async: true

  alias Aiur.LandingWatch.{Journal, LandingReconciliation, MergeQueueHead}
  alias Aiur.MergePolicyCLI

  @head String.duplicate("a", 40)
  @group String.duplicate("b", 40)
  @start 1_000
  @threshold 20 * 60_000

  setup do
    path = Path.join(System.tmp_dir!(), "merge-queue-head-#{System.unique_integer([:positive])}.json")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(path) end)
    pr = pr("entry-1", @group)
    opts = [journal_path: path, token: "test-token", parse_repo_fun: fn -> {:ok, {"owner", "repo"}} end, base_branch: "integration"]
    %{pr: pr, opts: opts}
  end

  test "one recovery at 20 minutes and one evidenced attention if a new group is also missing suites", %{pr: pr, opts: opts} do
    opts =
      opts
      |> transport(fn -> [] end)
      |> Keyword.put(:live_observations_fun, fn [pr], _ ->
        {:ok, [Map.put(pr, :raw, %{approval() | "reviewDecision" => nil, "reviews" => %{"nodes" => []}})]}
      end)

    pr = %{pr | review_decision: nil}
    assert :ok = poll(pr, @start, opts)
    assert :ok = poll(pr, @start + @threshold - 1, opts)
    refute_received :dequeue

    assert :ok = poll(pr, @start + @threshold, opts)
    assert_received :dequeue
    assert_received {:enable_auto_merge, %{"id" => "PR_42", "head" => @head}}
    assert {:ok, %{"merge_group_requeues" => [reserved_at]}} = Journal.state(opts)
    assert reserved_at == @start + @threshold

    new_group = String.duplicate("c", 40)
    Process.put(:expected_group, new_group)
    new_pr = %{pr("entry-2", new_group) | review_decision: nil}
    assert :ok = poll(new_pr, @start + @threshold + 1, opts)
    refute_received {:attention, _}
    assert :ok = poll(new_pr, @start + 2 * @threshold + 1, opts)
    assert_received {:attention, evidence}
    assert evidence[:message] =~ "PR #42 (entry entry-2, merge-group SHA #{new_group})"
    assert evidence[:message] =~ "zero GitHub Actions check suites after one recovery attempt"

    assert :ok = poll(new_pr, @start + 3 * @threshold, opts)
    refute_received :dequeue
    refute_received {:enable_auto_merge, _}
    refute_received {:attention, _}
  end

  test "in-progress or queued Actions suites block recovery, including suites created during revalidation", %{pr: pr, opts: opts} do
    opts = transport(opts, fn -> Process.get(:queue_test_suites, []) end)
    assert :ok = poll(pr, @start, opts)

    live = Keyword.fetch!(opts, :live_observations_fun)

    race_opts =
      Keyword.put(opts, :live_observations_fun, fn prs, opts ->
        Process.put(:queue_test_suites, ["in_progress"])
        live.(prs, opts)
      end)

    assert :ok = poll(pr, @start + @threshold, race_opts)
    refute_received :dequeue
    assert line(opts, @start + @threshold) == "MERGE QUEUE head=#42 state=AWAITING_CHECKS age=1200s actions=in_progress observed=0s ago"

    Process.put(:queue_test_suites, ["queued"])
    assert :ok = poll(pr, @start + 2 * @threshold, opts)
    refute_received :dequeue
    assert line(opts, @start + 2 * @threshold) == "MERGE QUEUE head=#42 state=AWAITING_CHECKS age=2400s actions=queued observed=0s ago"
  end

  test "missing or incomplete suite evidence stays unknown in status and cannot mutate the queue", %{pr: pr, opts: opts} do
    opts = transport(opts, fn -> :incomplete end)
    assert :ok = poll(pr, @start, opts)
    assert :ok = poll(pr, @start + @threshold, opts)
    refute_received :dequeue
    assert line(opts, @start + @threshold) == "MERGE QUEUE head=#42 state=AWAITING_CHECKS age=1200s actions=unknown observed=0s ago"
  end

  test "the shared requeue cap defers a stale head until capacity is available", %{pr: pr, opts: opts} do
    opts = transport(opts, fn -> [] end)
    assert :ok = poll(pr, @start, opts)
    capped_at = @start + @threshold
    Enum.each(1..4, fn _ -> assert :ok = Journal.reserve_merge_group_requeue(capped_at, opts) end)

    assert :ok = poll(pr, capped_at, opts)
    refute_received :dequeue
    assert :ok = poll(pr, capped_at + 15 * 60_000, opts)
    assert_received :dequeue
  end

  test "an interrupted attempt leaving the PR unqueued raises one attention without replaying the mutations", %{pr: pr, opts: opts} do
    opts = transport(opts, fn -> [] end)
    request = Keyword.fetch!(opts, :request_fun)

    interrupted =
      Keyword.put(opts, :request_fun, fn
        %{caller: "landing_watch_queue_head_auto_merge"} -> throw(:poll_interrupted)
        call -> request.(call)
      end)

    assert :ok = poll(pr, @start, opts)
    assert catch_throw(poll(pr, @start + @threshold, interrupted)) == :poll_interrupted
    assert_received :dequeue
    unqueued = %{pr | merge_queue_entry: nil}
    assert :ok = poll(unqueued, @start + 2 * @threshold, opts)
    assert_received {:attention, evidence}
    assert evidence[:message] =~ "entry entry-1, merge-group SHA #{@group}"
    assert evidence[:message] =~ "outside the queue and auto-merge was not confirmed"

    assert :ok = poll(unqueued, @start + 3 * @threshold, opts)
    refute_received {:attention, _}
    refute_received :dequeue
    refute_received {:enable_auto_merge, _}
  end

  test "a locally held dequeue leaves the attempt and shared capacity available", %{pr: pr, opts: opts} do
    opts = transport(opts, fn -> [] end)
    request = Keyword.fetch!(opts, :request_fun)

    held =
      Keyword.put(opts, :request_fun, fn
        %{caller: "landing_watch_queue_head_dequeue"} -> {:error, {:aiur, :locally_held, :test}}
        call -> request.(call)
      end)

    assert :ok = poll(pr, @start, opts)
    assert :ok = poll(pr, @start + @threshold, held)
    assert {:ok, %{"merge_group_requeues" => []}} = Journal.state(opts)
    refute_received {:attention, _}
    refute_received {:enable_auto_merge, _}

    assert :ok = poll(pr, @start + @threshold + 1, opts)
    assert_received :dequeue
    assert_received {:enable_auto_merge, _}
  end

  defp transport(opts, suites) do
    Keyword.merge(opts,
      queue_reconcile_fun: fn _, _ -> :ok end,
      merge_queue_watchdog_fun: fn _, _ -> :ok end,
      live_observations_fun: fn [pr], _ -> {:ok, [Map.put(pr, :raw, approval())]} end,
      request_fun: fn
        %{method: :get, url: url, caller: "landing_watch_queue_head_suites"} ->
          group = Process.get(:expected_group, @group)
          assert String.ends_with?(url, "/commits/#{group}/check-suites?app_id=15368&per_page=100")
          check_suites(suites.())

        %{method: :post, body: %{"query" => query, "variables" => variables}} ->
          mutation(query, variables)
      end,
      alert_emitter: fn "system.pr.landing.merge_queue_recovery_gave_up", evidence ->
        send(self(), {:attention, evidence})
        :ok
      end
    )
  end

  defp check_suites(:incomplete), do: {:ok, %{status: 200, body: %{"total_count" => 1, "check_suites" => []}}}

  defp check_suites(statuses) do
    suites = Enum.map(statuses, &%{"app" => %{"slug" => "github-actions"}, "status" => &1})
    {:ok, %{status: 200, body: %{"total_count" => length(suites), "check_suites" => suites}}}
  end

  defp mutation(query, variables) do
    cond do
      query =~ "dequeuePullRequest" ->
        assert variables == %{id: "PR_42"} or variables == %{"id" => "PR_42"}
        send(self(), :dequeue)
        {:ok, %{status: 200, body: %{"data" => %{"dequeuePullRequest" => %{"mergeQueueEntry" => %{"id" => "entry-1"}}}}}}

      query =~ "enablePullRequestAutoMerge" ->
        send(self(), {:enable_auto_merge, variables})
        {:ok, %{status: 200, body: %{"data" => %{"enablePullRequestAutoMerge" => %{"pullRequest" => %{"number" => 42}}}}}}
    end
  end

  defp poll(pr, now, opts) do
    observations =
      if is_map(pr.merge_queue_entry) do
        [%{pr | base: "other-base", number: 22}, %{pr | merge_queue_entry: Map.put(pr.merge_queue_entry, "position", 2), number: 23}, pr]
      else
        [pr]
      end

    assert :ok = Journal.retain_current_heads(observations, opts)
    LandingReconciliation.process(observations, Keyword.put(opts, :now_ms, now), fn _, _ -> :ok end)
  end

  defp line(opts, now) do
    assert {:ok, journal} = Journal.state(opts)
    MergePolicyCLI.queue_line(%{watcher: :running, queue_head: MergeQueueHead.snapshot(journal)}, now)
  end

  defp approval, do: %{"state" => "OPEN", "isDraft" => false, "reviewDecision" => "APPROVED", "headRefOid" => @head, "reviews" => %{"nodes" => [%{"commit" => %{"oid" => @head}}]}}

  defp pr(entry_id, group) do
    %{
      number: 42,
      head: @head,
      base: "integration",
      state: "OPEN",
      draft?: false,
      auto_merge_request: nil,
      mergeable: "UNKNOWN",
      review_decision: "APPROVED",
      node_id: "PR_42",
      merge_queue_entry: %{
        "id" => entry_id,
        "state" => "AWAITING_CHECKS",
        "position" => 1,
        "headCommit" => %{"oid" => group},
        "enqueuedAt" => DateTime.from_unix!(@start, :millisecond) |> DateTime.to_iso8601()
      }
    }
  end
end
