defmodule Aiur.GitHub.PublicationSidecarTest do
  use ExUnit.Case, async: true

  @moduletag :tmp_dir

  alias Aiur.GitHub.Publication.Sidecar

  setup %{tmp_dir: root} do
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    %{tmp_dir: root}
  end

  test "imports the submitted commit and pushes it only after the authorized base", %{
    tmp_dir: root
  } do
    fixture = publication_fixture(root)
    staging = Path.join(root, "staging")
    File.mkdir!(staging)
    head_sha = fixture.commit_sha

    assert {:ok, ^head_sha} = Sidecar.run(Map.put(fixture, :staging, staging))

    assert git!(root, ["--git-dir", fixture.repo_url, "rev-parse", "refs/heads/aiur/17-ticket"])
           |> String.trim() == fixture.commit_sha
  end

  test "accepts uppercase hexadecimal case for the tested base and commit", %{tmp_dir: root} do
    fixture = publication_fixture(root)
    staging = Path.join(root, "staging")
    File.mkdir!(staging)

    request =
      fixture
      |> Map.put(:base_sha, String.upcase(fixture.base_sha))
      |> Map.put(:commit_sha, String.upcase(fixture.commit_sha))
      |> Map.put(:staging, staging)

    assert {:ok, head_sha} = Sidecar.run(request)
    assert head_sha == fixture.commit_sha
  end

  test "accepts a push whose remote update succeeded before the client reported failure", %{
    tmp_dir: root
  } do
    fixture = publication_fixture(root)
    git_wrapper = Path.join(root, "git-wrapper")
    File.write!(git_wrapper, git_push_failure_wrapper())
    File.chmod!(git_wrapper, 0o700)
    staging = Path.join(root, "staging")
    File.mkdir!(staging)

    assert {:ok, head_sha} =
             fixture
             |> Map.put(:git_path, git_wrapper)
             |> Map.put(:staging, staging)
             |> Sidecar.run()

    assert git!(root, ["--git-dir", fixture.repo_url, "rev-parse", "refs/heads/aiur/17-ticket"])
           |> String.trim() == head_sha
  end

  test "imports a format patch into staging and pushes the resulting commit", %{tmp_dir: root} do
    fixture = publication_fixture(root)

    {patch, 0} =
      System.cmd("git", [
        "-C",
        fixture.workspace,
        "format-patch",
        "--stdout",
        "#{fixture.base_sha}..#{fixture.commit_sha}"
      ])

    staging = Path.join(root, "staging")
    File.mkdir!(staging)

    assert {:ok, head_sha} =
             fixture
             |> Map.delete(:commit_sha)
             |> Map.put(:format_patch, patch)
             |> Map.put(:staging, staging)
             |> Sidecar.run()

    remote_sha =
      git!(root, ["--git-dir", fixture.repo_url, "rev-parse", "refs/heads/aiur/17-ticket"])
      |> String.trim()

    assert remote_sha == head_sha
  end

  test "imports a format patch without ambient git identity", %{tmp_dir: root} do
    fixture = publication_fixture(root)

    {patch, 0} =
      System.cmd("git", [
        "-C",
        fixture.workspace,
        "format-patch",
        "--stdout",
        "#{fixture.base_sha}..#{fixture.commit_sha}"
      ])

    git_wrapper = Path.join(root, "git-without-identity")
    File.write!(git_wrapper, git_without_identity_wrapper())
    File.chmod!(git_wrapper, 0o700)
    staging = Path.join(root, "staging")
    File.mkdir!(staging)

    assert {:ok, head_sha} =
             fixture
             |> Map.delete(:commit_sha)
             |> Map.put(:format_patch, patch)
             |> Map.put(:git_path, git_wrapper)
             |> Map.put(:staging, staging)
             |> Sidecar.run()

    assert git!(root, ["--git-dir", fixture.repo_url, "rev-parse", "refs/heads/aiur/17-ticket"])
           |> String.trim() == head_sha
  end

  test "retrying the same format patch preserves its commit identity", %{tmp_dir: root} do
    fixture = publication_fixture(root)

    {patch, 0} =
      System.cmd("git", ["-C", fixture.workspace, "format-patch", "--stdout", "#{fixture.base_sha}..#{fixture.commit_sha}"])

    patch = String.replace(patch, ~r/^Date: .*$/m, "Date: Thu, 1 Jan 1970 00:00:00 +0000")

    first_stage = Path.join(root, "first-stage")
    second_stage = Path.join(root, "second-stage")
    first_git = Path.join(root, "first-git")
    second_git = Path.join(root, "second-git")
    File.mkdir!(first_stage)
    File.mkdir!(second_stage)
    File.write!(first_git, git_committer_date_wrapper("2001-01-01T00:00:00Z"))
    File.write!(second_git, git_committer_date_wrapper("2002-01-01T00:00:00Z"))
    File.chmod!(first_git, 0o700)
    File.chmod!(second_git, 0o700)
    request = fixture |> Map.delete(:commit_sha) |> Map.put(:format_patch, patch)

    assert {:ok, first_head} =
             request |> Map.put(:git_path, first_git) |> Map.put(:staging, first_stage) |> Sidecar.run()

    assert {:ok, second_head} =
             request |> Map.put(:git_path, second_git) |> Map.put(:staging, second_stage) |> Sidecar.run()

    assert second_head == first_head
  end

  test "publishes a tested head when the base advances without rewriting the ticket branch", %{tmp_dir: root} do
    fixture = publication_fixture(root)
    base_mover = Path.join(root, "base-mover")
    git!(root, ["clone", "--branch", "main", fixture.repo_url, base_mover])
    git!(base_mover, ["config", "user.email", "agent@example.test"])
    git!(base_mover, ["config", "user.name", "Agent"])
    File.write!(Path.join(base_mover, "base-update.txt"), "advanced\n")
    git!(base_mover, ["add", "base-update.txt"])
    git!(base_mover, ["commit", "-m", "advance base"])
    git!(base_mover, ["push", "origin", "HEAD:refs/heads/main"])
    staging = Path.join(root, "staging")
    File.mkdir!(staging)

    assert {:ok, head} = Sidecar.run(Map.put(fixture, :staging, staging))

    assert git!(root, ["--git-dir", fixture.repo_url, "rev-parse", "refs/heads/aiur/17-ticket"])
           |> String.trim() == head
  end

  test "refuses to rewind a ticket branch when a stale publication is retried", %{tmp_dir: root} do
    fixture = publication_fixture(root)
    initial_staging = Path.join(root, "initial-staging")
    File.mkdir!(initial_staging)
    assert {:ok, first_head} = Sidecar.run(Map.put(fixture, :staging, initial_staging))

    stale_workspace = Path.join(root, "stale-workspace")
    git!(root, ["clone", "--no-checkout", fixture.repo_url, stale_workspace])
    git!(stale_workspace, ["checkout", "-b", "aiur/17-ticket", fixture.base_sha])
    git!(stale_workspace, ["config", "user.email", "agent@example.test"])
    git!(stale_workspace, ["config", "user.name", "Agent"])
    File.write!(Path.join(stale_workspace, "stale.txt"), "stale\n")
    git!(stale_workspace, ["add", "stale.txt"])
    git!(stale_workspace, ["commit", "-m", "stale publication"])
    stale_head = git!(stale_workspace, ["rev-parse", "HEAD"]) |> String.trim()

    staging = Path.join(root, "stale-staging")
    File.mkdir!(staging)

    assert {:error, :publication_would_rewind_branch} =
             fixture
             |> Map.put(:workspace, stale_workspace)
             |> Map.put(:commit_sha, stale_head)
             |> Map.put(:staging, staging)
             |> Sidecar.run()

    assert git!(root, ["--git-dir", fixture.repo_url, "rev-parse", "refs/heads/aiur/17-ticket"])
           |> String.trim() == first_head
  end

  test "publishes a worker rebased onto a moved descendant base", %{tmp_dir: root} do
    # Regression guard: fast-forward movement stays publishable when the start commit remains an ancestor.
    fixture = publication_fixture(root)
    initial_staging = Path.join(root, "initial-staging")
    File.mkdir!(initial_staging)
    assert {:ok, _initial_head} = Sidecar.run(Map.put(fixture, :staging, initial_staging))

    mover = Path.join(root, "base-mover")
    git!(root, ["clone", "--branch", "main", fixture.repo_url, mover])
    git!(mover, ["config", "user.email", "agent@example.test"])
    git!(mover, ["config", "user.name", "Agent"])
    File.write!(Path.join(mover, "base-update.txt"), "advanced\n")
    git!(mover, ["add", "base-update.txt"])
    git!(mover, ["commit", "-m", "advance base"])
    git!(mover, ["push", "origin", "HEAD:refs/heads/main"])
    git!(fixture.workspace, ["fetch", "origin", "main"])
    git!(fixture.workspace, ["rebase", "origin/main"])

    staging = Path.join(root, "staging")
    File.mkdir!(staging)
    current_base = git!(mover, ["rev-parse", "HEAD"]) |> String.trim()
    current_head = git!(fixture.workspace, ["rev-parse", "HEAD"]) |> String.trim()

    request =
      fixture
      |> Map.put(:authorized_base_sha, fixture.base_sha)
      |> Map.put(:base_sha, current_base)
      |> Map.put(:commit_sha, current_head)
      |> Map.put(:staging, staging)

    assert {:ok, head} = Sidecar.run(request)
    assert git!(root, ["--git-dir", fixture.repo_url, "rev-parse", "refs/heads/aiur/17-ticket"]) |> String.trim() == head
  end

  test "rejects a worker rebased onto a base outside the authorized history", %{tmp_dir: root} do
    fixture = publication_fixture(root)
    mover = Path.join(root, "unrelated-base")
    git!(root, ["init", "-b", "main", mover])
    git!(mover, ["config", "user.email", "agent@example.test"])
    git!(mover, ["config", "user.name", "Agent"])
    File.write!(Path.join(mover, "unrelated.txt"), "unrelated\n")
    git!(mover, ["add", "unrelated.txt"])
    git!(mover, ["commit", "-m", "unrelated base"])
    git!(mover, ["remote", "add", "origin", fixture.repo_url])
    git!(mover, ["push", "--force", "origin", "HEAD:refs/heads/main"])

    current_base = git!(mover, ["rev-parse", "HEAD"]) |> String.trim()
    rebased_workspace = Path.join(root, "rebased-workspace")
    git!(root, ["clone", "--branch", "main", fixture.repo_url, rebased_workspace])
    git!(rebased_workspace, ["config", "user.email", "agent@example.test"])
    git!(rebased_workspace, ["config", "user.name", "Agent"])
    git!(rebased_workspace, ["branch", "-m", "aiur/17-ticket"])
    File.write!(Path.join(rebased_workspace, "rebased-change.txt"), "ticket\n")
    git!(rebased_workspace, ["add", "rebased-change.txt"])
    git!(rebased_workspace, ["commit", "-m", "rebased ticket change"])
    current_head = git!(rebased_workspace, ["rev-parse", "HEAD"]) |> String.trim()
    staging = Path.join(root, "staging")
    File.mkdir!(staging)

    request =
      fixture
      |> Map.put(:workspace, rebased_workspace)
      |> Map.put(:authorized_base_sha, fixture.base_sha)
      |> Map.put(:base_sha, current_base)
      |> Map.put(:commit_sha, current_head)
      |> Map.put(:staging, staging)

    assert {:error, :base_commit_changed} = Sidecar.run(request)

    {_output, status} =
      System.cmd("git", ["--git-dir", fixture.repo_url, "show-ref", "--quiet", "--verify", "refs/heads/aiur/17-ticket"])

    assert status != 0
  end

  defp publication_fixture(root) do
    remote = Path.join(root, "remote.git")
    workspace = Path.join(root, "workspace")
    git!(root, ["init", "--bare", remote])
    git!(root, ["init", "-b", "aiur/17-ticket", workspace])
    git!(workspace, ["config", "user.email", "agent@example.test"])
    git!(workspace, ["config", "user.name", "Agent"])
    File.write!(Path.join(workspace, "base.txt"), "base\n")
    git!(workspace, ["add", "base.txt"])
    git!(workspace, ["commit", "-m", "base"])
    base_sha = git!(workspace, ["rev-parse", "HEAD"]) |> String.trim()
    git!(workspace, ["remote", "add", "origin", remote])
    git!(workspace, ["push", "origin", "HEAD:refs/heads/main"])
    File.write!(Path.join(workspace, "change.txt"), "ticket\n")
    git!(workspace, ["add", "change.txt"])
    git!(workspace, ["commit", "-m", "ticket change"])

    %{
      workspace: workspace,
      branch: "aiur/17-ticket",
      base_sha: base_sha,
      base_ref: "refs/heads/main",
      repo_url: remote,
      git_path: "/usr/bin/git",
      git_env: [],
      commit_sha: git!(workspace, ["rev-parse", "HEAD"]) |> String.trim()
    }
  end

  defp git!(path, args) do
    {output, 0} = Aiur.TestGit.cmd(["-C", path | args])
    output
  end

  defp git_push_failure_wrapper do
    """
    #!/bin/sh
    push=0
    for arg in "$@"; do
      if [ "$arg" = "push" ]; then push=1; fi
    done
    /usr/bin/git "$@"
    status=$?
    if [ "$push" -eq 1 ] && [ "$status" -eq 0 ]; then exit 1; fi
    exit "$status"
    """
  end

  defp git_committer_date_wrapper(date) do
    """
    #!/bin/sh
    export GIT_COMMITTER_DATE='#{date}'
    exec /usr/bin/git "$@"
    """
  end

  defp git_without_identity_wrapper do
    """
    #!/bin/sh
    unset GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
    export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
    exec /usr/bin/git "$@"
    """
  end
end
