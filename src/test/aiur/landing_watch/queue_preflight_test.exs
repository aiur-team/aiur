defmodule Aiur.LandingWatch.QueuePreflightTest do
  use ExUnit.Case, async: true

  alias Aiur.LandingWatch.{ConflictUpdate, QueueAdmission}

  test "preflight replays the queue before attributing a candidate conflict" do
    cache =
      Path.join(
        System.tmp_dir!(),
        "landing-queue-order-#{System.unique_integer([:positive])}.git"
      )

    work = cache <> ".work"

    on_exit(fn ->
      Aiur.TestCleanup.rm_rf!(cache)
      Aiur.TestCleanup.rm_rf!(work)
    end)

    {_, 0} = System.cmd("git", ["init", "--bare", "--quiet", cache])
    {_, 0} = System.cmd("git", ["clone", "--quiet", cache, work])
    git = fn args -> System.cmd("git", ["-C", work | args]) end
    {_, 0} = git.(["config", "user.email", "test@example.invalid"])
    {_, 0} = git.(["config", "user.name", "Test"])
    File.write!(Path.join(work, "base.txt"), "base\n")
    {_, 0} = git.(["add", "."])
    {tree, 0} = git.(["write-tree"])
    {base, 0} = git.(["commit-tree", String.trim(tree), "-m", "base"])
    base = String.trim(base)
    {_, 0} = git.(["update-ref", "refs/heads/main", base])
    File.write!(Path.join(work, "shared.txt"), "candidate\n")
    {_, 0} = git.(["add", "."])
    {tree, 0} = git.(["write-tree"])
    {candidate, 0} = git.(["commit-tree", String.trim(tree), "-p", base, "-m", "candidate"])
    {_, 0} = git.(["read-tree", base])
    File.rm!(Path.join(work, "shared.txt"))
    File.write!(Path.join(work, "other.txt"), "first ahead\n")
    {_, 0} = git.(["add", "."])
    {tree, 0} = git.(["write-tree"])
    {first, 0} = git.(["commit-tree", String.trim(tree), "-p", base, "-m", "first ahead"])
    {_, 0} = git.(["read-tree", base])
    File.rm!(Path.join(work, "other.txt"))
    File.write!(Path.join(work, "shared.txt"), "ahead\n")
    {_, 0} = git.(["add", "."])
    {tree, 0} = git.(["write-tree"])
    {second, 0} = git.(["commit-tree", String.trim(tree), "-p", base, "-m", "second ahead"])

    {_, 0} =
      git.([
        "push",
        "origin",
        "#{base}:refs/heads/main",
        "#{String.trim(candidate)}:refs/pull/17/head",
        "#{String.trim(first)}:refs/pull/500/head",
        "#{String.trim(second)}:refs/pull/501/head"
      ])

    assert {:ok, [501]} =
             ConflictUpdate.conflicts_with_queue(%{number: 17, base: "main"}, [500, 501],
               conflict_remote: cache,
               conflict_cache: cache <> ".git-check"
             )

    parent = self()

    merge = fn left, right ->
      send(parent, {:merge, left, right})

      case {left, right} do
        {"refs/aiur/conflict/17/base", "refs/aiur/conflict/17/candidate"} ->
          {:ok, "base-candidate"}

        {"refs/aiur/conflict/17/base", "refs/aiur/conflict/17/ahead/500"} ->
          {:ok, "queue-500"}

        {"queue-500", "refs/aiur/conflict/17/candidate"} ->
          {:ok, "candidate-after-500"}

        {"queue-500", "refs/aiur/conflict/17/ahead/501"} ->
          {:ok, "queue-501"}

        {"queue-501", "refs/aiur/conflict/17/candidate"} ->
          {:error, :merge_conflict}
      end
    end

    assert {:ok, [501]} =
             ConflictUpdate.conflicts_with_queue(%{number: 17, base: "main"}, [500, 501],
               conflict_remote: cache,
               conflict_cache: cache <> ".check",
               merge_commit_fun: merge
             )

    assert_received {:merge, "queue-500", "refs/aiur/conflict/17/ahead/501"}
    assert_received {:merge, "queue-501", "refs/aiur/conflict/17/candidate"}
  end

  test "conflicting admission routes to rework without enqueueing" do
    parent = self()
    observation = %{number: 17, head: "head-sha", merge_queue_entry: nil, auto_merge_request: nil}

    journal =
      Path.join(System.tmp_dir!(), "queue-admission-#{System.unique_integer([:positive])}.json")

    on_exit(fn -> Aiur.TestCleanup.rm_rf!(journal) end)

    opts = [
      journal_path: journal,
      revalidate_fun: fn _, _, _ -> :ok end,
      attribution_fun: fn _ -> {:ok, :clean} end,
      queue_preflight_fun: fn _, _ -> {:ok, {:conflict, [501]}} end
    ]

    enqueue = fn _observation, _opts -> send(parent, :enqueued) end

    rework = fn observed, failures, _opts ->
      send(parent, {:rework, observed, failures})
      :ok
    end

    assert :ok = QueueAdmission.run(observation, opts, enqueue, rework)

    assert_received {:rework, %{conflicting_queue_prs: [501]}, [%{name: "Merge conflict with base"}]}

    refute_received :enqueued
  end
end
