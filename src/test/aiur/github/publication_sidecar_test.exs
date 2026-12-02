defmodule Aiur.GitHub.PublicationSidecarTest do
  use ExUnit.Case, async: true

  @moduletag :tmp_dir

  alias Aiur.GitHub.Publication.Sidecar

  setup %{tmp_dir: root} do
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    %{tmp_dir: root}
  end

  test "imports the submitted commit and pushes it only after the authorized base", %{tmp_dir: root} do
    fixture = publication_fixture(root)
    staging = Path.join(root, "staging")
    File.mkdir!(staging)
    head_sha = fixture.commit_sha

    assert {:ok, ^head_sha} = Sidecar.run(Map.put(fixture, :staging, staging))

    assert git!(root, ["--git-dir", fixture.repo_url, "rev-parse", "refs/heads/aiur/17-ticket"]) |> String.trim() == fixture.commit_sha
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
end
