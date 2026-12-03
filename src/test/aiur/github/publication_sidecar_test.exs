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

  test "rejects publication after the tested base ref advances", %{tmp_dir: root} do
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

    assert {:error, :base_commit_changed} = Sidecar.run(Map.put(fixture, :staging, staging))

    assert git!(root, ["--git-dir", fixture.repo_url, "branch", "--list", "aiur/17-ticket"])
           |> String.trim() == ""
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
    {output, 0} = System.cmd("git", ["-C", path | args], stderr_to_stdout: true)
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
end
