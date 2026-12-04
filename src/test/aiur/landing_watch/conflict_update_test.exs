defmodule Aiur.LandingWatch.ConflictUpdateTest do
  use ExUnit.Case, async: true

  alias Aiur.LandingWatch
  alias Aiur.LandingWatch.{ConflictUpdate, Journal}
  alias Aiur.Orchestrator.{Calls, State}

  @green %{"id" => 60, "name" => "ci gate", "status" => "completed", "conclusion" => "success", "check_suite" => %{"id" => 101}}
  @repo "owner/repo"
  @agent_base String.duplicate("b", 40)
  @refused {:error, {:github, :http, %{status: 422}}}

  test "queue preflight reports ahead PRs that conflict with the candidate integration" do
    cache = Path.join(System.tmp_dir!(), "landing-conflict-queue-#{System.unique_integer([:positive])}.git")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(cache) end)
    {_, 0} = System.cmd("git", ["init", "--bare", "--quiet", cache])
    work = cache <> ".work"
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(work) end)
    {_, 0} = System.cmd("git", ["clone", "--quiet", cache, work])
    git = fn args -> System.cmd("git", ["-C", work | args]) end
    {_, 0} = git.(["config", "user.email", "test@example.invalid"])
    {_, 0} = git.(["config", "user.name", "Test"])
    File.write!(Path.join(work, "base.txt"), "base\n")
    {_, 0} = git.(["add", "."])
    {base, 0} = git.(["write-tree"])
    {base_commit, 0} = git.(["commit-tree", String.trim(base), "-m", "base"])
    base_commit = String.trim(base_commit)
    {_, 0} = git.(["update-ref", "refs/heads/main", base_commit])
    File.write!(Path.join(work, "shared.txt"), "candidate\n")
    {_, 0} = git.(["add", "."])
    {candidate_tree, 0} = git.(["write-tree"])
    {candidate_commit, 0} = git.(["commit-tree", String.trim(candidate_tree), "-p", base_commit, "-m", "candidate"])
    {_, 0} = git.(["read-tree", base_commit])
    File.rm!(Path.join(work, "shared.txt"))
    File.write!(Path.join(work, "other.txt"), "first ahead\n")
    {_, 0} = git.(["add", "."])
    {ahead_tree, 0} = git.(["write-tree"])
    {ahead_commit, 0} = git.(["commit-tree", String.trim(ahead_tree), "-p", base_commit, "-m", "ahead"])
    {_, 0} = git.(["read-tree", base_commit])
    File.rm!(Path.join(work, "other.txt"))
    File.write!(Path.join(work, "shared.txt"), "ahead\n")
    {_, 0} = git.(["add", "."])
    {second_ahead_tree, 0} = git.(["write-tree"])
    {second_ahead_commit, 0} = git.(["commit-tree", String.trim(second_ahead_tree), "-p", base_commit, "-m", "second ahead"])

    {_, 0} =
      git.([
        "push",
        "origin",
        "#{String.trim(base_commit)}:refs/heads/main",
        "#{String.trim(candidate_commit)}:refs/pull/17/head",
        "#{String.trim(ahead_commit)}:refs/pull/500/head",
        "#{String.trim(second_ahead_commit)}:refs/pull/501/head"
      ])

    assert {:ok, [501]} = ConflictUpdate.conflicts_with_queue(%{number: 17, base: "main"}, [500, 501], conflict_remote: cache, conflict_cache: cache <> ".check")
    assert {:ok, []} = ConflictUpdate.conflicts_with_queue(%{number: 17, base: "main"}, [], conflict_remote: cache, conflict_cache: cache <> ".base-check")

    parent = self()

    merge_commit_fun = fn left, right ->
      send(parent, {:preflight_merge, left, right})

      case {left, right} do
        {"refs/aiur/conflict/17/base", "refs/aiur/conflict/17/candidate"} -> {:ok, "base-candidate"}
        {"refs/aiur/conflict/17/base", "refs/aiur/conflict/17/ahead/500"} -> {:ok, "queue-500"}
        {"queue-500", "refs/aiur/conflict/17/candidate"} -> {:ok, "candidate-after-500"}
        {"queue-500", "refs/aiur/conflict/17/ahead/501"} -> {:ok, "queue-501"}
        {"queue-501", "refs/aiur/conflict/17/candidate"} -> {:error, :merge_conflict}
      end
    end

    assert {:ok, [501]} =
             ConflictUpdate.conflicts_with_queue(%{number: 17, base: "main"}, [500, 501],
               conflict_remote: cache,
               conflict_cache: cache <> ".ordered-check",
               merge_commit_fun: merge_commit_fun
             )

    assert_received {:preflight_merge, "refs/aiur/conflict/17/base", "refs/aiur/conflict/17/candidate"}
    assert_received {:preflight_merge, "refs/aiur/conflict/17/base", "refs/aiur/conflict/17/ahead/500"}
    assert_received {:preflight_merge, "queue-500", "refs/aiur/conflict/17/candidate"}
    assert_received {:preflight_merge, "queue-500", "refs/aiur/conflict/17/ahead/501"}
    assert_received {:preflight_merge, "queue-501", "refs/aiur/conflict/17/candidate"}
  end

  test "a clean update-branch merges main and re-arms auto-merge with no rework turn, once per main SHA" do
    parent = self()
    opts = cycle_opts(parent, conflicting(), {:ok, %{}})

    assert :ok = LandingWatch.poll(opts)
    assert_received {:update_branch, 17, "head-sha"}
    refute_received {:auto_merge, _, _}
    refute_received {:transition, _, _, _}
    refute_received {:comment, _, _}
    refute_received {:withdraw, _}

    # GitHub's merge commit has not landed yet: the same head on the same main is held, not re-updated or reworked.
    assert :ok = LandingWatch.poll(opts)
    refute_received {:update_branch, _, _}
    refute_received {:transition, _, _, _}

    assert :ok = LandingWatch.poll(Keyword.put(opts, :observe_fun, fn _ -> {:ok, [%{conflicting() | base_oid: "main-2"}]} end))
    assert_received {:update_branch, 17, "head-sha"}
  end

  test "a conflict found by the pre-enqueue read is updated the same way" do
    parent = self()
    observation = %{conflicting() | mergeable: "MERGEABLE", merge_state_status: "CLEAN"}
    opts = cycle_opts(parent, observation, {:ok, %{}}) |> Keyword.put(:revalidate_fun, fn 17, "head-sha", _ -> {:error, :merge_conflict} end)

    assert :ok = LandingWatch.poll(opts)
    assert_received {:update_branch, 17, "head-sha"}
    refute_received {:enqueued, _}
    refute_received {:transition, _, _, _}
  end

  test "a merge-group held head is not updated or routed back toward auto-merge" do
    parent = self()
    observation = conflicting()
    opts = cycle_opts(parent, observation, {:ok, %{}})
    path = Keyword.fetch!(opts, :journal_path)

    assert :ok = Journal.hold_merge_group_head(observation.number, observation.head, journal_path: path)
    assert :ok = LandingWatch.poll(opts)

    refute_received {:update_branch, _, _}
    refute_received {:auto_merge, _, _}
    refute_received {:transition, _, _, _}
  end

  test "a refused update-branch routes to rebase-only rework naming the conflicting files" do
    parent = self()
    opts = cycle_opts(parent, conflicting(), @refused)

    assert :ok = LandingWatch.poll(opts)
    assert_received {:update_branch, 17, "head-sha"}
    assert_received {:transition, "17", "rework", _}
    assert_received {:comment, "17", body}
    assert body =~ "Rebase only"
    assert body =~ "GitHub refused to update the branch."
    assert body =~ "Conflicting files: `lib/a.ex`, `docs/b.md`."
    refute_received {:auto_merge, _, _}

    assert :ok = LandingWatch.poll(Keyword.put(opts, :ticket_state_fun, fn "17", _ -> {:ok, %{state: "rework", paused?: false}} end))
    refute_received {:update_branch, _, _}
  end

  test "a refusal whose files cannot be listed still states the refusal" do
    parent = self()
    opts = cycle_opts(parent, conflicting(), @refused) |> Keyword.put(:conflict_files_fun, fn _, _ -> {:error, :conflict_fetch_failed} end)

    assert :ok = LandingWatch.poll(opts)
    assert_received {:comment, "17", body}
    assert body =~ "GitHub refused to update the branch. The conflicting files could not be listed."
  end

  # Each state is its own test, so removing the ownership guard fails every one of them.
  for {label, state} <- [
        {"another instance's prefix (looks up as other)", %{state: "other", paused?: false}},
        {"a foreign ticket", %{state: "foreign", paused?: false}},
        {"an Executor-held review ticket", %{state: "human-review", paused?: false, held?: true}}
      ] do
    @state state
    test "#{label} is never updated" do
      opts = cycle_opts(self(), conflicting(), {:ok, %{}}) |> Keyword.put(:ticket_state_fun, fn "17", _ -> {:ok, @state} end)
      assert ConflictUpdate.attempt(conflicting(), opts) == if(Map.get(@state, :held?), do: :held, else: :skip)
      refute_received {:update_branch, _, _}
    end
  end

  test "the hosted review policy recovers an idle transitional ticket and waits when its worker is live" do
    observation = Map.put(conflicting(), :state, "OPEN")
    settings = %{tracker: %{base_branch: "main", github: %{repo: @repo}}, merge_policy: %{review_policy: %{"mode" => "required"}}}
    opts = cycle_opts(self(), observation, {:ok, %{}}) |> Keyword.put(:policy_settings, fn -> {:ok, settings} end)

    for state <- ["rework", "in-progress"] do
      opts = Keyword.merge(opts, journal_path: Path.join(tmp_dir(), "journal.json"), ticket_state_fun: fn "17", _ -> {:ok, state} end)
      state_with_worker = %State{running: %{"17" => %{identifier: "17", pid: self()}}}

      live_worker = fn identifier ->
        {:reply, live?, ^state_with_worker} = Calls.handle_call({:landing_worker_live, identifier}, nil, state_with_worker)
        live?
      end

      assert :ok = LandingWatch.poll(Keyword.put(opts, :worker_live_fun, live_worker))
      refute_received {:update_branch, _, _}
      refute_received {:transition, _, _, _}

      assert :ok = LandingWatch.poll(opts)
      assert_received {:update_branch, 17, "head-sha"}
      refute_received {:transition, _, _, _}
    end
  end

  test "an agent-reviewed PR re-arms on the exact daemon merge head when its contribution is identical" do
    opts = agent_update_opts(self(), :identical)

    assert :ok = LandingWatch.poll(opts)
    assert_received {:disable_auto_merge, 17}
    assert_received {:update_branch, 17, _}
    refute_received {:auto_merge, _, _}

    assert :ok = LandingWatch.process(daemon_merge(), opts)
    assert_received {:auto_merge, "PR_node", "merge-sha"}
    refute_received {:transition, _, _, _}
  end

  test "a changed daemon merge head asks the worker for a fresh review" do
    opts = agent_update_opts(self(), {:changed, %{reason: :contribution_changed, hunks: []}})

    assert :ok = LandingWatch.poll(opts)
    assert_received {:update_branch, 17, _}
    assert :ok = LandingWatch.process(daemon_merge(), opts)
    assert_received {:transition, "17", "rework", _}
    assert_received {:comment, "17", message}
    assert message =~ "fresh agent review"
    assert message =~ "`merge-sha`"
    assert_received {:lift_pause, "17", "agent:paused"}
    refute_received {:auto_merge, _, _}
  end

  test "an agent-reviewed merge can carry across a second, verified advance of the base" do
    newer = String.duplicate("c", 40)
    merge = daemon_merge()
    observation = %{merge | base_oid: newer, head_parents: [hd(merge.head_parents), newer]}

    compare = "/compare/#{@agent_base}...#{newer}?per_page=1"
    opts = agent_update_opts(self(), :identical) |> Keyword.put(:update_compare_fun, fn ^compare, _ -> {:ok, %{"status" => "ahead"}} end)

    assert :ok = LandingWatch.poll(opts)
    assert_received {:update_branch, 17, _}
    assert :ok = LandingWatch.process(observation, opts)
    assert_received {:auto_merge, "PR_node", "merge-sha"}
  end

  test "a fork with a local ticket branch name cannot trigger a branch update or rework" do
    conflicting = conflicting()
    fork_rest = put_in(conflicting.rest, ["head", "repo", "full_name"], "other/fork")
    observation = %{conflicting | rest: fork_rest, auto_merge_request: %{}} |> Map.put(:state, "OPEN")

    assert :ok = LandingWatch.poll(cycle_opts(self(), observation, @refused))
    refute_received {:update_branch, _, _}
    refute_received {:withdraw, _}
    refute_received {:transition, _, _, _}
  end

  test "managed landing disarms before an update and keeps native auto-merge off afterward" do
    settings = %{tracker: %{base_branch: "main", github: %{repo: @repo}}, merge_policy: %{ci: "wait", review_policy: %{"mode" => "required"}}}

    opts =
      agent_update_opts(self(), :identical)
      |> Keyword.put(:policy_settings, fn -> {:ok, settings} end)
      |> Keyword.put(:ticket_state_fun, fn "17", _ -> {:ok, "rework"} end)
      |> Keyword.put(:comment_fun, fn id, body -> send(self(), {:comment, id, body}) && :ok end)

    now = 1_000_000
    opts = Keyword.put(opts, :now_ms, now)
    for _ <- 1..4, do: assert(:ok = Journal.reserve_merge_group_requeue(now, opts))

    assert :ok = LandingWatch.poll(opts)
    assert_received {:disable_auto_merge, 17}
    refute_received {:update_branch, _, _}

    {:ok, [armed]} = opts[:observe_fun].(opts)
    later = Keyword.put(opts, :now_ms, now + 15 * 60_000)
    assert :ok = LandingWatch.process(%{armed | auto_merge_request: nil}, later)
    assert_received {:update_branch, 17, _}
    assert :ok = ConflictUpdate.retry_arm(daemon_merge(), later)
    assert_received {:comment, "17", _}
    refute_received {:auto_merge, _, _}
  end

  test "Aiur's agent review still needs passing pre-PR lint at the daemon merge head" do
    merge = daemon_merge()
    rest = put_in(merge.rest, ["head", "repo", "full_name"], "aiur-team/aiur")
    rest = put_in(rest, ["base", "repo", "full_name"], "aiur-team/aiur")

    opts = agent_update_opts(self(), :identical)

    assert :ok = LandingWatch.poll(opts)
    assert_received {:update_branch, 17, _}
    assert :ok = ConflictUpdate.retry_arm(%{merge | rest: rest}, opts)
    assert_received {:transition, "17", "rework", _}
    refute_received {:auto_merge, _, _}
  end

  test "a conflicting or blocked approved head raises one attention after 30 uninterrupted minutes" do
    observation = Map.put(conflicting(), :state, "OPEN")
    emitter = fn topic, evidence -> send(self(), {:attention, topic, evidence}) && :ok end

    for stuck <- [observation, %{observation | mergeable: "MERGEABLE", merge_state_status: "BLOCKED", auto_merge_request: %{}}] do
      opts = cycle_opts(self(), stuck, {:ok, %{}}) |> Keyword.merge(worker_live_fun: fn "17" -> true end, alert_emitter: emitter)
      clean = %{stuck | draft?: true}
      now = 1_000_000
      assert :ok = LandingWatch.process(stuck, Keyword.put(opts, :now_ms, now))
      assert :ok = LandingWatch.process(clean, Keyword.put(opts, :now_ms, now + 60_000))
      assert :ok = LandingWatch.process(stuck, Keyword.put(opts, :now_ms, now + 120_000))
      assert :ok = LandingWatch.process(stuck, Keyword.put(opts, :now_ms, now + 31 * 60_000))
      refute_received {:attention, "system.pr.landing.approved_stuck", _}

      assert :ok = LandingWatch.process(stuck, Keyword.put(opts, :now_ms, now + 32 * 60_000))
      assert_received {:attention, "system.pr.landing.approved_stuck", evidence}
      assert evidence[:needs_attention]
      assert evidence[:message] =~ "PR #17"
      assert evidence[:reason] =~ if(stuck.mergeable == "CONFLICTING", do: "CONFLICTING", else: "BLOCKED")

      assert :ok = LandingWatch.process(stuck, Keyword.put(opts, :now_ms, now + 33 * 60_000))
      refute_received {:attention, "system.pr.landing.approved_stuck", _}
    end
  end

  defp agent_update_opts(parent, verdict) do
    head = String.duplicate("a", 40)
    body = "## Agent review\n\nReviewed head: #{head}\n"
    rest = Map.merge(conflicting().rest, %{"body" => body, "user" => %{"login" => "worker"}})
    raw = %{"reviewDecision" => "REVIEW_REQUIRED", "headRefOid" => head, "isDraft" => false}
    observation = %{conflicting() | head: head, base_oid: @agent_base, rest: rest, raw: raw, review_decision: "REVIEW_REQUIRED", auto_merge_request: %{}} |> Map.put(:state, "OPEN")
    review = %{"state" => "COMMENTED", "user" => %{"login" => "worker"}, "commit_id" => head, "body" => "Agent review at #{head}\nNo findings."}

    Keyword.merge(cycle_opts(parent, observation, {:ok, %{}}),
      agent_review: %{always_human_paths: [".github/**"]},
      review_paths_fun: fn 17, _ -> {:ok, ["src/feature.ex"]} end,
      review_comments_fun: fn 17, _ -> {:ok, [review], nil} end,
      disable_auto_merge_fun: fn 17, _ -> send(parent, {:disable_auto_merge, 17}) && {:ok, [:auto_merge_disabled]} end,
      approval_carry_classifier: fn ^head, "merge-sha", 17, _ -> verdict end
    )
  end

  defp daemon_merge do
    head = String.duplicate("a", 40)

    %{conflicting() | head: "merge-sha", head_parents: [head, @agent_base], base_oid: @agent_base, mergeable: "MERGEABLE", merge_state_status: "CLEAN", raw: %{}, review_decision: "REVIEW_REQUIRED"}
    |> Map.put(:state, "OPEN")
  end

  test "a PR with no ticket branch is never updated" do
    unlinked = %{conflicting() | rest: %{"head" => %{"ref" => "feature/no-ticket"}}}
    assert :skip = ConflictUpdate.attempt(unlinked, cycle_opts(self(), unlinked, {:ok, %{}}))
    refute_received {:update_branch, _, _}
  end

  test "a failed auto-merge arm is retried on the merge head and never on an unrelated push" do
    parent = self()
    arms = :atomics.new(1, [])

    auto_merge = fn id, head, _ ->
      send(parent, {:auto_merge, id, head})
      if :atomics.add_get(arms, 1, 1) == 1, do: {:error, :not_ready}, else: :ok
    end

    opts = cycle_opts(parent, conflicting(), {:ok, %{}}) |> Keyword.put(:auto_merge_fun, auto_merge)
    assert :ok = LandingWatch.poll(opts)
    assert_received {:update_branch, 17, "head-sha"}
    refute_received {:auto_merge, _, _}

    # GitHub still shows the old head: nothing to arm yet.
    assert :ok = LandingWatch.poll(opts)
    refute_received {:auto_merge, _, _}

    # The merge head carries no approval; only the arm row lets it through.
    merge_head = %{conflicting() | head: "merge-sha", head_parents: ["head-sha", "main-1"], mergeable: "MERGEABLE", raw: %{conflicting().raw | "headRefOid" => "merge-sha"}}
    merge_opts = Keyword.put(opts, :observe_fun, fn _ -> {:ok, [merge_head]} end)
    assert :ok = LandingWatch.poll(merge_opts)
    assert_received {:auto_merge, "PR_node", "merge-sha"}

    assert :ok = LandingWatch.poll(merge_opts)
    assert_received {:auto_merge, "PR_node", "merge-sha"}

    assert :ok = LandingWatch.poll(merge_opts)
    refute_received {:auto_merge, _, _}
    refute_received {:update_branch, _, _}
    refute_received {:transition, _, _, _}
  end

  test "an arm row never arms a head that does not descend from the updated head" do
    parent = self()
    opts = cycle_opts(parent, conflicting(), {:ok, %{}}) |> Keyword.put(:auto_merge_fun, fn _, _, _ -> {:error, :not_ready} end)
    assert :ok = LandingWatch.poll(opts)

    other_push = %{conflicting() | head: "agent-sha", head_parents: ["some-other-sha"], mergeable: "MERGEABLE", raw: %{conflicting().raw | "headRefOid" => "agent-sha"}}
    armed = Keyword.put(opts, :auto_merge_fun, fn id, head, _ -> send(parent, {:auto_merge, id, head}) && :ok end)
    assert :ok = LandingWatch.poll(Keyword.put(armed, :observe_fun, fn _ -> {:ok, [other_push]} end))
    refute_received {:auto_merge, _, _}
  end

  test "a queued conflicting PR is withdrawn before the daemon attempts its exact-head update" do
    parent = self()

    assert :ok = LandingWatch.poll(cycle_opts(parent, %{conflicting() | merge_queue_entry: %{"id" => "MQE_1"}}, {:ok, %{}}))
    assert_received {:withdraw, 17}
    assert_received {:update_branch, 17, "head-sha"}
    refute_received {:transition, _, _, _}
  end

  test "a draft, an unapproved head, or a request-changes head is never updated" do
    parent = self()
    opts = cycle_opts(parent, conflicting(), {:ok, %{}})
    changes_requested = %{conflicting() | review_decision: "CHANGES_REQUESTED", raw: %{conflicting().raw | "reviewDecision" => "CHANGES_REQUESTED"}}
    stale_approval = %{conflicting() | raw: %{conflicting().raw | "reviews" => %{"nodes" => [%{"commit" => %{"oid" => "older-sha"}}]}}}

    for observation <- [%{conflicting() | draft?: true}, changes_requested, stale_approval] do
      assert :skip = ConflictUpdate.attempt(observation, opts)
    end

    refute_received {:update_branch, _, _}
  end

  test "the shared automatic-requeue cap holds the update without routing rework" do
    parent = self()
    opts = cycle_opts(parent, conflicting(), {:ok, %{}}) |> Keyword.put(:now_ms, 1_000_000)
    for _ <- 1..4, do: assert(:ok = Journal.reserve_merge_group_requeue(1_000_000, opts))

    assert :ok = LandingWatch.poll(opts)
    refute_received {:update_branch, _, _}
    refute_received {:transition, _, _, _}

    assert :ok = LandingWatch.poll(Keyword.put(opts, :now_ms, 1_000_000 + 15 * 60_000))
    assert_received {:update_branch, 17, "head-sha"}
  end

  test "conflict_files lists the paths a local merge-tree finds in conflict" do
    root = tmp_dir()
    origin = Path.join(root, "origin")

    git = fn args ->
      {output, 0} = System.cmd("git", ["-C", origin, "-c", "user.name=t", "-c", "user.email=t@t" | args], stderr_to_stdout: true)
      String.trim(output)
    end

    File.mkdir_p!(origin)
    git.(["init", "--quiet", "--initial-branch=main"])
    File.write!(Path.join(origin, "a.txt"), "base\n")
    File.write!(Path.join(origin, "clean.txt"), "base\n")
    git.(["add", "."])
    git.(["commit", "--quiet", "-m", "base"])
    File.write!(Path.join(origin, "a.txt"), "pr\n")
    git.(["add", "a.txt"])
    pr_tree = git.(["write-tree"])
    pr_commit = git.(["commit-tree", pr_tree, "-p", "HEAD", "-m", "pr"])
    git.(["update-ref", "refs/pull/9/head", pr_commit])
    File.write!(Path.join(origin, "a.txt"), "main\n")
    File.write!(Path.join(origin, "clean.txt"), "main\n")
    git.(["commit", "--quiet", "-am", "main"])

    opts = [conflict_remote: origin, conflict_cache: Path.join(root, "cache.git")]
    assert {:ok, ["a.txt"]} = ConflictUpdate.conflict_files(%{number: 9, base: "main"}, opts)
    # Per-PR refs, so a second daemon's fetch for another PR cannot replace this head.
    assert {_, 0} = System.cmd("git", ["-C", Path.join(root, "cache.git"), "rev-parse", "--verify", "refs/aiur/conflict/9/head"])
  end

  defp cycle_opts(parent, observation, update_result) do
    path = Path.join(tmp_dir(), "journal.json")
    :ok = Journal.record_pause_writer("17", :approval_pause, journal_path: path)

    [
      observe_fun: fn _ -> {:ok, [observation]} end,
      journal_prune_fun: fn _, _ -> :ok end,
      queue_reconcile_fun: fn _, _ -> :ok end,
      approved_fun: fn _, _ -> {:ok, true} end,
      worker_live_fun: fn "17" -> false end,
      agent_review: nil,
      update_observe_fun: fn 17, _ ->
        {:ok,
         %{
           "state" => "OPEN",
           "headRefOid" => observation.head,
           "baseRefName" => observation.base,
           "baseRefOid" => observation.base_oid,
           "isDraft" => false,
           "mergeQueueEntry" => nil,
           "reviewDecision" => observation.review_decision
         }}
      end,
      required_checks_fun: fn _ -> {:ok, [%{name: "ci gate", app_id: nil}]} end,
      ci_status_fun: fn _, _ -> {:ok, %{check_runs: [@green], commit_status: %{"state" => "success", "statuses" => []}}} end,
      revalidate_fun: fn _, _, _ -> :ok end,
      attribution_fun: fn _ -> {:ok, :clean} end,
      enqueue_fun: fn pr ->
        send(parent, {:enqueued, pr.head})
        {:ok, "entry-1"}
      end,
      update_branch_fun: fn number, head, _ ->
        send(parent, {:update_branch, number, head})
        update_result
      end,
      auto_merge_fun: fn id, head, _ ->
        send(parent, {:auto_merge, id, head})
        :ok
      end,
      conflict_files_fun: fn %{number: 17}, _ -> {:ok, ["lib/a.ex", "docs/b.md"]} end,
      ticket_state_fun: fn "17", _ -> {:ok, %{state: "human-review", paused?: true}} end,
      withdraw_fun: fn number ->
        send(parent, {:withdraw, number})
        {:ok, [:dequeued]}
      end,
      transition_fun: fn id, target, options ->
        send(parent, {:transition, id, target, options})
        :ok
      end,
      comment_fun: fn id, body ->
        send(parent, {:comment, id, body})
        :ok
      end,
      write_marker_fun: fn id, :remove, label, _writer_opts ->
        send(parent, {:lift_pause, id, label})
        :ok
      end,
      pause_label: "agent:paused",
      journal_path: path,
      alert_emitter: fn _, _ -> :ok end
    ]
  end

  defp conflicting do
    %{
      number: 17,
      node_id: "PR_node",
      head: "head-sha",
      base: "main",
      base_oid: "main-1",
      head_parents: ["parent-sha"],
      draft?: false,
      review_decision: "APPROVED",
      mergeable: "CONFLICTING",
      merge_state_status: "DIRTY",
      merge_queue_entry: nil,
      auto_merge_request: nil,
      rest: %{"head" => %{"ref" => "aiur/17-work", "repo" => %{"full_name" => @repo}}, "base" => %{"repo" => %{"full_name" => @repo}}},
      raw: %{"reviewDecision" => "APPROVED", "headRefOid" => "head-sha", "isDraft" => false, "reviews" => %{"nodes" => [%{"commit" => %{"oid" => "head-sha"}}]}}
    }
  end

  defp tmp_dir do
    path = Path.join(System.tmp_dir!(), "landing-watch-conflict-update-#{System.unique_integer([:positive])}")
    File.mkdir_p!(path)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(path) end)
    path
  end
end
