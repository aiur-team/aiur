defmodule Aiur.Events.GithubCIPoller.ApprovalCarryRebaseTest do
  use Aiur.TestSupport

  alias Aiur.Events.GithubCIPoller.ApprovalCarry

  @tag :tmp_dir
  test "an identical rebased contribution carries even when the REST base comparison is capped", %{tmp_dir: repo} do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    git(repo, ["init", "-b", "main"])
    git(repo, ["config", "user.email", "test@example.invalid"])
    git(repo, ["config", "user.name", "Test"])
    git(repo, ["config", "uploadpack.allowFilter", "true"])
    git(repo, ["config", "uploadpack.allowAnySHA1InWant", "true"])
    approved_base = commit(repo, "base", "reviewed-file", "old\n")
    git(repo, ["switch", "-c", "feature"])
    approved = commit(repo, "approved", "reviewed-file", "new\n")
    git(repo, ["switch", "main"])
    for n <- 1..301, do: File.write!(Path.join(repo, "upstream-#{n}"), "upstream\n")
    git(repo, ["add", "."])
    git(repo, ["commit", "-m", "advance base"])
    current_base = git(repo, ["rev-parse", "HEAD"])
    git(repo, ["switch", "feature"])
    git(repo, ["rebase", "main"])
    rebased = git(repo, ["rev-parse", "HEAD"])
    refute approved == rebased
    assert {_, 1} = System.cmd("git", ["-C", repo, "merge-base", "--is-ancestor", approved, rebased])

    opts = [token: "test-token", base_branch: "main", approval_carry_git_remote: "file://#{repo}"]
    request = request_fun({approved_base, approved}, {current_base, rebased}, rebased)
    assert :carried = ApprovalCarry.classify(approved, rebased, 5962, Keyword.put(opts, :request_fun, request))

    request = request_fun({approved_base, approved}, {current_base, rebased}, approved)
    assert {:changed, %{reason: :tested_head_stale}} = ApprovalCarry.classify(approved, rebased, 5962, Keyword.put(opts, :request_fun, request))

    changed = commit(repo, "edit after rebase", "reviewed-file", "different\n")
    request = request_fun({approved_base, approved}, {current_base, changed}, changed, "different")
    assert {:changed, %{reason: {:unavailable, :comparison_incomplete}}} = ApprovalCarry.classify(approved, changed, 5962, Keyword.put(opts, :request_fun, request))
  end

  defp request_fun({approved_base, approved}, {current_base, current}, tested, current_line \\ "new") do
    compare = fn base, line ->
      %{"merge_base_commit" => %{"sha" => base}, "files" => [%{"filename" => "reviewed-file", "patch" => "@@ -1 +1 @@\n-old\n+#{line}"}]}
    end

    payloads = %{
      "pulls/5962" => %{"body" => "## Local tests\nTested head: #{tested}\n"},
      "compare/main...#{approved}" => compare.(approved_base, "new"),
      "compare/main...#{current}" => compare.(current_base, current_line),
      "compare/#{approved_base}...#{current_base}" => %{"status" => "ahead", "files" => Enum.map(1..300, &%{"filename" => "upstream-#{&1}"})}
    }

    fn req ->
      [_, path] = String.split(req.url, "/repos/owner/repo/", parts: 2)
      {:ok, %{status: 200, body: Map.fetch!(payloads, path)}}
    end
  end

  defp commit(repo, message, path, contents) do
    File.write!(Path.join(repo, path), contents)
    git(repo, ["add", "--", path])
    git(repo, ["commit", "-m", message])
    git(repo, ["rev-parse", "HEAD"])
  end

  defp git(repo, args) do
    assert {output, 0} = System.cmd("git", ["-C", repo | args], stderr_to_stdout: true)
    String.trim(output)
  end
end
