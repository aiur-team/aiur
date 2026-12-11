defmodule Aiur.Scripts.AgentWorktreeTest do
  @moduledoc """
  Guards #2362: concurrent review agents on one box share a scratchpad root
  and used to create worktrees at the same generic path (`wt/`, `worktree`,
  `pr`, `build`), letting the second agent silently repoint the first's
  checkout at a different branch mid-run so mutation tests ran against the
  wrong tree. `scripts/agent-worktree` gives every worktree a collision-proof
  path and branch (PR number + per-agent unique component), fails loudly when
  the target path already exists, prunes stale worktrees, and asserts a
  worktree's HEAD matches the intended SHA before a mutation batch.
  """
  use ExUnit.Case, async: true

  @helper Path.expand("../../../scripts/agent-worktree", __DIR__)

  # Run git and the helper against the REAL git binary. In an agent workspace
  # PATH, bare `git` resolves to the guard wrapper, which is a separate,
  # deliberately-stricter surface (tested in `agent_github_guard/git_guard_test.exs`).
  # Here the helper's own logic is the unit under test.
  defp real_git, do: System.get_env("AIUR_REAL_GIT") || System.find_executable("git")

  defp clean_env(extra \\ []) do
    git_dir = Path.dirname(real_git())

    [
      {"PATH", git_dir <> ":/usr/bin:/bin"},
      {"AIUR_REAL_GIT", real_git()}
    ] ++ extra
  end

  # `System.cmd("git", ...)` resolves the executable from the Erlang VM's PATH,
  # not the `env:` option, so the wrapper would be found here. Passing the
  # absolute real-git path keeps these fixtures on the real binary.
  defp git!(repo, args) do
    {output, 0} = System.cmd(real_git(), args, cd: repo, env: clean_env(), stderr_to_stdout: true)
    String.trim(output)
  end

  defp run_helper!(repo, args) do
    System.cmd(@helper, args, cd: repo, env: clean_env(), stderr_to_stdout: true)
  end

  # The create lock as a holder leaves it: a directory naming the holder pid
  # and that process start time, in the form the helper reads back.
  defp hold_create_lock!(repo, pid, started) do
    lock = Path.join(repo, ".git/agent-worktree-create.lock")
    File.mkdir!(lock)
    File.write!(Path.join(lock, "owner"), "#{pid}\n#{started}\n")
    lock
  end

  defp process_start(pid) do
    {out, 0} = System.cmd("ps", ["-o", "lstart=", "-p", pid], env: [{"TZ", "UTC"}, {"LC_ALL", "C"}])
    String.trim(out)
  end

  defp write!(repo, path, contents) do
    File.write!(Path.join(repo, path), contents)
  end

  defp commit_all!(repo, message) do
    git!(repo, ["add", "-A"])
    git!(repo, ["commit", "-q", "-m", message])
  end

  defp new_repo! do
    root = Path.join(System.tmp_dir!(), "aiur-agent-worktree-#{System.unique_integer([:positive])}")
    repo = Path.join(root, "repo")
    origin = Path.join(root, "origin.git")
    File.mkdir_p!(repo)
    git!(repo, ["init", "-q", "-b", "main"])
    git!(repo, ["config", "user.name", "Aiur Test"])
    git!(repo, ["config", "user.email", "aiur@example.test"])
    git!(root, ["init", "--bare", "-q", origin])
    git!(repo, ["remote", "add", "origin", origin])
    write!(repo, "README.md", "seed\n")
    commit_all!(repo, "seed")
    git!(repo, ["push", "-q", "-u", "origin", "main"])
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    {repo, origin}
  end

  # Publish a PR head ref on the origin remote and return its commit sha. The
  # local `main` branch stays behind the PR change, so a correctly-checked-out
  # worktree is observably at the PR head, not at main.
  defp add_pr!(repo, pr) do
    branch = "feature-#{pr}"
    git!(repo, ["checkout", "-q", "-b", branch])
    write!(repo, "feature-#{pr}.txt", "feature #{pr}\n")
    commit_all!(repo, "feature for pr #{pr}")
    head = git!(repo, ["rev-parse", "HEAD"])
    git!(repo, ["push", "-q", "origin", "#{branch}:refs/pull/#{pr}/head"])
    git!(repo, ["checkout", "-q", "main"])
    head
  end

  test "path prints a collision-proof path carrying the PR number and a unique component" do
    {repo, _origin} = new_repo!()

    {out1, 0} = run_helper!(repo, ["path", "123"])
    {out2, 0} = run_helper!(repo, ["path", "123"])
    path1 = String.trim(out1)
    path2 = String.trim(out2)

    # PR number is embedded and recognizable
    assert path1 =~ ".worktrees/pr-123-"
    # a per-agent unique component makes every call distinct
    assert path1 != path2
    # `path` prints a candidate; it creates nothing
    refute File.dir?(path1)
  end

  test "create checks out the PR head in a unique worktree with a unique branch" do
    {repo, _origin} = new_repo!()
    pr_head = add_pr!(repo, 123)

    {out, 0} = run_helper!(repo, ["create", "123"])
    path = String.trim(out)

    assert path =~ ".worktrees/pr-123-"
    assert File.dir?(path)
    # the worktree is at the PR head commit, not at main
    assert git!(path, ["rev-parse", "HEAD"]) == pr_head
    assert git!(path, ["rev-parse", "HEAD"]) != git!(repo, ["rev-parse", "HEAD"])
    # the local branch mirrors the unique path, so two same-PR agents never
    # collide on the branch name either
    assert git!(path, ["branch", "--show-current"]) =~ "pr-123-"
  end

  test "create does not prune another worktree between metadata creation and initialization" do
    {repo, _origin} = new_repo!()
    pr_head = add_pr!(repo, 123)

    # Git creates this directory before writing its initializing lock and
    # gitdir backlink. Another helper's fetch must not run maintenance in that
    # interval: worktree-prune treats the incomplete directory as disposable.
    git!(repo, ["config", "maintenance.auto", "true"])
    git!(repo, ["config", "maintenance.autoDetach", "false"])
    git!(repo, ["config", "maintenance.worktree-prune.enabled", "true"])
    git!(repo, ["config", "maintenance.worktree-prune.auto", "1"])
    initializing = Path.join(repo, ".git/worktrees/in-progress")
    File.mkdir_p!(initializing)

    {output, 0} = run_helper!(repo, ["create", "123"])

    assert File.dir?(initializing), "fetch pruned a worktree whose initialization is still in progress"
    assert git!(String.trim(output), ["rev-parse", "HEAD"]) == pr_head
  end

  test "two concurrent worktree creations for the same PR get distinct paths and both succeed" do
    {repo, _origin} = new_repo!()
    pr_head = add_pr!(repo, 123)

    results =
      1..2
      |> Task.async_stream(fn _ -> run_helper!(repo, ["create", "123"]) end,
        max_concurrency: 2,
        timeout: 30_000
      )
      |> Enum.map(fn {:ok, {out, status}} -> {String.trim(out), status} end)

    assert Enum.all?(results, fn {_path, status} -> status == 0 end),
           "both concurrent creations must succeed: #{inspect(results)}"

    paths = Enum.map(results, fn {path, _status} -> path end)
    assert length(Enum.uniq(paths)) == 2, "concurrent same-PR paths must be distinct"
    assert Enum.all?(paths, &File.dir?/1)
    Enum.each(paths, fn path -> assert git!(path, ["rev-parse", "HEAD"]) == pr_head end)
  end

  # #4193: the concurrent test above only loses the race about once in 240
  # creates, so this pins the serialization itself. Git writes
  # .git/worktrees/<id>/commondir non-atomically and every other create reads
  # it; a create must not touch worktree metadata while another one holds the
  # per-repository lock.
  test "create waits for the per-repository create lock before touching worktree metadata" do
    {repo, _origin} = new_repo!()
    pr_head = add_pr!(repo, 123)

    lock = hold_create_lock!(repo, System.pid(), process_start(System.pid()))

    task = Task.async(fn -> run_helper!(repo, ["create", "123", "--unique", "waiter"]) end)

    assert Task.yield(task, 1_000) == nil, "create ran while another create held the lock"
    refute File.dir?(Path.join(repo, ".git/worktrees/pr-123-waiter"))
    assert git!(repo, ["branch", "--list", "pr-123-waiter"]) == ""

    File.rm_rf!(lock)

    {out, 0} = Task.await(task, 30_000)
    assert git!(String.trim(out), ["rev-parse", "HEAD"]) == pr_head
    refute File.dir?(lock), "create must release the lock when it finishes"
  end

  # A create killed with SIGKILL cannot release its lock. Without reclaim every
  # later create waits out the full 300s bound and fails, so this test would
  # time out rather than finish.
  test "create takes over a lock whose holder pid is dead" do
    {repo, _origin} = new_repo!()
    pr_head = add_pr!(repo, 123)

    {dead_pid, 0} = System.cmd("sh", ["-c", "echo $$"])
    lock = hold_create_lock!(repo, String.trim(dead_pid), "Thu Jan  1 00:00:00 1970")

    {out, 0} = run_helper!(repo, ["create", "123", "--unique", "heir"])

    assert git!(String.trim(out), ["rev-parse", "HEAD"]) == pr_head
    refute File.dir?(lock), "the reclaimed lock must be released like any other"
  end

  # The recorded pid is alive here (it is this BEAM) but started at another
  # time, which is what a recycled pid looks like after the real holder died.
  test "create takes over a lock whose holder pid was reused by another process" do
    {repo, _origin} = new_repo!()
    pr_head = add_pr!(repo, 123)

    hold_create_lock!(repo, System.pid(), "Thu Jan  1 00:00:00 1970")

    {out, 0} = run_helper!(repo, ["create", "123", "--unique", "reused"])

    assert git!(String.trim(out), ["rev-parse", "HEAD"]) == pr_head
  end

  test "create refuses an existing worktree path instead of reusing or repointing it" do
    {repo, _origin} = new_repo!()
    add_pr!(repo, 123)

    {out1, 0} = run_helper!(repo, ["create", "123", "--unique", "fixed"])
    path = String.trim(out1)
    assert File.dir?(path)

    # The same --unique path is taken: creation must fail loudly (exit 64)
    {out2, 64} = run_helper!(repo, ["create", "123", "--unique", "fixed"])
    assert out2 =~ "refusing create"
    assert out2 =~ "already exists"
    assert out2 =~ "do not reuse or repoint"

    # the original worktree is untouched
    assert git!(path, ["branch", "--show-current"]) == "pr-123-fixed"
  end

  test "prune removes worktrees whose branch is merged into the base and keeps the rest" do
    {repo, _origin} = new_repo!()
    add_pr!(repo, 123)
    add_pr!(repo, 456)

    {out1, 0} = run_helper!(repo, ["create", "123", "--unique", "merged"])
    {out2, 0} = run_helper!(repo, ["create", "456", "--unique", "kept"])
    path_merged = String.trim(out1)
    path_kept = String.trim(out2)
    branch_merged = git!(path_merged, ["branch", "--show-current"])

    # merge the first worktree's branch into main so it becomes stale
    git!(repo, ["merge", "-q", "--no-edit", "-m", "merge", branch_merged])

    # dry-run reports but removes nothing
    {dry, 0} = run_helper!(repo, ["prune", "--base", "main", "--dry-run"])
    assert dry =~ "would remove stale worktree"
    assert dry =~ path_merged
    assert File.dir?(path_merged)

    # real prune removes the merged worktree and keeps the unmerged one and the
    # main checkout
    {out, 0} = run_helper!(repo, ["prune", "--base", "main"])
    assert out =~ "removed stale worktree"
    assert out =~ path_merged
    refute File.dir?(path_merged)
    assert File.dir?(path_kept)
    assert git!(repo, ["rev-parse", "--show-toplevel"]) == repo
  end

  # #2741: a create holds the lock from before it registers the worktree until
  # it is initialized. `git worktree prune` deletes a registration with no
  # gitdir backlink yet, so prune must wait for that lock.
  test "prune waits for a concurrent create instead of pruning its half-initialized worktree" do
    {repo, _origin} = new_repo!()
    lock = hold_create_lock!(repo, System.pid(), process_start(System.pid()))
    initializing = Path.join(repo, ".git/worktrees/in-progress")
    File.mkdir_p!(initializing)

    task = Task.async(fn -> run_helper!(repo, ["prune", "--base", "main"]) end)

    assert Task.yield(task, 1_000) == nil, "prune ran while a create held the lock"
    assert File.dir?(initializing), "prune removed a worktree a concurrent create is still initializing"

    File.rm_rf!(initializing)
    File.rm_rf!(lock)
    assert {_out, 0} = Task.await(task, 30_000)
    refute File.dir?(lock), "prune must release the lock when it finishes"
  end

  test "prune default scope leaves non-.worktrees worktrees alone and never the main checkout; --all reaches them" do
    {repo, _origin} = new_repo!()
    add_pr!(repo, 123)
    add_pr!(repo, 456)

    {out1, 0} = run_helper!(repo, ["create", "123", "--unique", "merged"])
    path_merged = String.trim(out1)
    branch_merged = git!(path_merged, ["branch", "--show-current"])

    # a human-style worktree outside .worktrees/ on the same commit the helper
    # worktree is on, with its own branch so git does not refuse the checkout
    human = Path.join(repo, "wt-human")
    git!(repo, ["worktree", "add", "-q", "-b", "human-merged", human, branch_merged])

    # merge the branch into main so both the helper worktree and the human one
    # are stale
    git!(repo, ["merge", "-q", "--no-edit", "-m", "merge", branch_merged])

    # default scope: only the .worktrees/ helper root is pruned; the human
    # worktree and the main checkout are untouched
    {dry, 0} = run_helper!(repo, ["prune", "--base", "main", "--dry-run"])
    assert dry =~ "would remove stale worktree"
    assert dry =~ path_merged
    refute dry =~ human
    refute String.contains?(dry, "would remove stale worktree #{repo} (branch main")
    assert File.dir?(human)

    {out, 0} = run_helper!(repo, ["prune", "--base", "main"])
    assert out =~ "removed stale worktree"
    assert out =~ path_merged
    refute File.dir?(path_merged)
    # the human worktree survives a default-scope prune
    assert File.dir?(human)
    assert git!(repo, ["rev-parse", "--show-toplevel"]) == repo

    # --all extends the sweep to the human worktree, but the main checkout is
    # still never a candidate (the awk `first` skip drops it before any branch
    # test, so `main`, an ancestor of itself, is not removed)
    {dry_all, 0} = run_helper!(repo, ["prune", "--base", "main", "--all", "--dry-run"])
    assert dry_all =~ "would remove stale worktree"
    assert dry_all =~ human
    refute String.contains?(dry_all, "would remove stale worktree #{repo} (branch main")

    {out_all, 0} = run_helper!(repo, ["prune", "--base", "main", "--all"])
    assert out_all =~ "removed stale worktree"
    assert out_all =~ human
    refute File.dir?(human)
    assert git!(repo, ["rev-parse", "--show-toplevel"]) == repo
  end

  test "create ensures the .worktrees directory is gitignored" do
    {repo, _origin} = new_repo!()
    add_pr!(repo, 123)

    {_out, 0} = run_helper!(repo, ["create", "123", "--unique", "ignored"])
    ignore_file = Path.join(repo, ".gitignore")
    assert File.exists?(ignore_file)
    assert File.read!(ignore_file) =~ ".worktrees"
    # git agrees the worktree root is ignored
    {ignore_out, 0} = System.cmd(real_git(), ["check-ignore", ".worktrees/"], cd: repo, env: clean_env())
    assert ignore_out =~ ".worktrees"
  end

  test "path and create refuse a unique component that is empty, path-escaping, or contains whitespace" do
    {repo, _origin} = new_repo!()
    add_pr!(repo, 123)

    {empty_out, 1} = run_helper!(repo, ["path", "123", "--unique", ""])
    assert empty_out =~ "invalid unique component"

    {slash_out, 1} = run_helper!(repo, ["path", "123", "--unique", "../../escaped"])
    assert slash_out =~ "invalid unique component"

    {space_out, 1} = run_helper!(repo, ["path", "123", "--unique", "bad name"])
    assert space_out =~ "invalid unique component"

    # the same validation guards create, not just path
    {create_out, 1} = run_helper!(repo, ["create", "123", "--unique", "a/b"])
    assert create_out =~ "invalid unique component"
  end

  test "list shows the registered worktrees with their branches" do
    {repo, _origin} = new_repo!()
    add_pr!(repo, 123)

    {out, 0} = run_helper!(repo, ["create", "123", "--unique", "listed"])
    path = String.trim(out)

    {list_out, 0} = run_helper!(repo, ["list"])
    assert list_out =~ path
    assert list_out =~ "pr-123-listed"
  end

  test "head-check passes when the worktree is at the intended SHA and fails loudly on drift" do
    {repo, _origin} = new_repo!()
    pr_head = add_pr!(repo, 123)

    {out, 0} = run_helper!(repo, ["create", "123", "--unique", "checked"])
    path = String.trim(out)

    # matching SHA passes (exit 0)
    {ok_out, 0} = run_helper!(repo, ["head-check", path, pr_head])
    assert ok_out =~ "HEAD ok"

    # drift from the intended SHA aborts loudly (exit 65), like a worktree
    # repointed at a different branch mid-run would
    write!(path, "drift.txt", "drift\n")
    git!(path, ["add", "-A"])
    git!(path, ["commit", "-q", "-m", "drift"])
    assert git!(path, ["rev-parse", "HEAD"]) != pr_head

    {drift_out, 65} = run_helper!(repo, ["head-check", path, pr_head])
    assert drift_out =~ "HEAD DRIFT"
    assert drift_out =~ "aborting"
    # the worktree still has the drifted content; only the check refused
    assert git!(path, ["rev-parse", "HEAD"]) != pr_head
  end

  test "head-check refuses a dirty tree even when HEAD matches, unless --allow-dirty" do
    {repo, _origin} = new_repo!()
    pr_head = add_pr!(repo, 123)

    {out, 0} = run_helper!(repo, ["create", "123", "--unique", "dirty"])
    path = String.trim(out)

    # the #2362 contamination shape: another agent copied files in and
    # overwrote a test file WITHOUT committing, so HEAD is unchanged but the
    # tree is not the one the batch would expect
    write!(path, "feature-123.txt", "overwritten\n")
    assert git!(path, ["rev-parse", "HEAD"]) == pr_head

    {dirty_out, 65} = run_helper!(repo, ["head-check", path, pr_head])
    assert dirty_out =~ "DIRTY TREE"
    assert dirty_out =~ "aborting"
    assert dirty_out =~ "--allow-dirty"

    # --allow-dirty is the explicit escape for the mutation batch's own
    # reverts and still asserts HEAD
    {ok_out, 0} = run_helper!(repo, ["head-check", path, pr_head, "--allow-dirty"])
    assert ok_out =~ "HEAD ok"
  end

  test "head-check requires a 40-hex sha and reports a path that is not a git worktree" do
    {repo, _origin} = new_repo!()
    add_pr!(repo, 123)

    {out, 0} = run_helper!(repo, ["create", "123", "--unique", "strict"])
    path = String.trim(out)

    {bad_sha, 1} = run_helper!(repo, ["head-check", path, "not-a-sha"])
    assert bad_sha =~ "40-hex commit sha"

    # a valid-character but wrong-length sha is refused too, not silently
    # compared (#2362 review nit)
    {short_sha, 1} = run_helper!(repo, ["head-check", path, "abc"])
    assert short_sha =~ "40-hex commit sha"
    assert short_sha =~ "abc"

    not_a_repo =
      Path.join(System.tmp_dir!(), "aiur-not-a-worktree-#{System.unique_integer([:positive])}")

    File.mkdir_p!(not_a_repo)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(not_a_repo) end)

    # A real directory under the workspace would inherit the workspace repo via
    # git's upward walk, so give it a `.git` gitfile pointing nowhere to make it
    # genuinely not a git worktree.
    File.write!(Path.join(not_a_repo, ".git"), "gitdir: /nonexistent-aiur-#{System.unique_integer([:positive])}\n")

    {not_wt, 64} = run_helper!(repo, ["head-check", not_a_repo, String.duplicate("a", 40)])
    assert not_wt =~ "not a git worktree"
  end
end
