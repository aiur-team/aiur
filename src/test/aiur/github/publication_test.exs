defmodule Aiur.GitHub.PublicationTest do
  use ExUnit.Case, async: true

  @moduletag :tmp_dir

  alias Aiur.GitHub.Publication

  @sha String.duplicate("a", 40)
  @base_sha String.duplicate("b", 40)

  setup %{tmp_dir: root} do
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    %{tmp_dir: root}
  end

  test "imports the current commit, pushes its ticket branch, and creates a draft PR", %{tmp_dir: root} do
    owner = self()
    head_sha = String.duplicate("c", 40)
    staging_root = Path.join(root, "staging")

    git_command = fn _git, args, _opts ->
      send(owner, {:git, Enum.drop(args, 2)})

      case Enum.drop(args, 2) do
        ["branch", "--show-current"] -> {"aiur/17-ticket\n", 0}
        ["rev-parse", "HEAD"] -> {head_sha <> "\n", 0}
        ["rev-parse", "refs/heads/publication^{commit}"] -> {head_sha <> "\n", 0}
        ["merge-base", "--is-ancestor", _ancestor, _descendant] -> {"", 0}
        _command -> {"", 0}
      end
    end

    create_fun = fn received_sha, branch, base, title, body, opts ->
      send(owner, {:create_pr, received_sha, branch, base, title, body, opts})
      {:ok, %{"number" => 17, "html_url" => "https://github.com/owner/repo/pull/17"}}
    end

    assert {:ok, %{pull_request: "https://github.com/owner/repo/pull/17", head: ^head_sha, branch: "aiur/17-ticket", base: "main"}} =
             Publication.publish(
               %{identifier: "17"},
               "/workspace",
               nil,
               request(base_sha: @base_sha, commit_sha: head_sha),
               repo: "owner/repo",
               base_branch: "main",
               daemon_token: "daemon-credential",
               staging_root: staging_root,
               git_command: git_command,
               create_fun: create_fun
             )

    assert_received {:git, ["fetch", "--no-tags", "origin", "refs/heads/main"]}
    assert_received {:git, ["push", "--no-verify", "origin", pushed_ref]}
    assert pushed_ref == "#{head_sha}:refs/heads/aiur/17-ticket"

    assert_received {:create_pr, ^head_sha, "aiur/17-ticket", "main", "Publish ticket", body, opts}
    assert opts[:token] == "daemon-credential"
    assert body =~ "Closes #17"
    assert body =~ "Tested head: #{head_sha}"
    assert body =~ "Base: main @ #{@base_sha}"

    assert File.ls!(staging_root) == []
  end

  test "rejects a branch that does not belong to the ticket before running git" do
    issue = %{identifier: "17"}

    assert {:error, :invalid_ticket_branch} =
             Publication.publish(issue, "/workspace", nil, request(branch: "aiur/18-other"),
               repo: "owner/repo",
               daemon_token: "machine-user",
               git_command: fn _git, _args, _opts -> flunk("invalid branch must not reach git") end
             )
  end

  test "rejects a handback based on a different optimistic blocker commit" do
    issue = %{
      identifier: "17",
      optimistic_start: %{
        primary: "16",
        blockers: [%{identifier: "16", ref: "refs/heads/aiur/16-base", sha: @sha}]
      }
    }

    assert {:error, :unauthorized_base} =
             Publication.publish(issue, "/workspace", nil, request(base_sha: String.duplicate("b", 40)),
               repo: "owner/repo",
               daemon_token: "machine-user",
               git_command: fn _git, _args, _opts -> flunk("unauthorized base must not reach git") end
             )
  end

  test "rejects an older workspace commit instead of publishing incomplete work" do
    older_sha = @sha
    current_sha = String.duplicate("b", 40)

    git_command = fn _git, args, _opts ->
      case Enum.drop(args, 2) do
        ["branch", "--show-current"] -> {"aiur/17-ticket\n", 0}
        ["rev-parse", "HEAD"] -> {current_sha <> "\n", 0}
        ["bundle", "create" | _rest] -> flunk("stale commit must be rejected before bundling")
        _staging_command -> {"", 0}
      end
    end

    assert {:error, :workspace_commit_mismatch} =
             Publication.publish(%{identifier: "17"}, "/workspace", nil, request(commit_sha: older_sha),
               repo: "owner/repo",
               daemon_token: "machine-user",
               git_command: git_command
             )
  end

  defp request(overrides) do
    Map.merge(
      %{
        "branch" => "aiur/17-ticket",
        "base_sha" => @base_sha,
        "commit_sha" => @sha,
        "title" => "Publish ticket",
        "body" => """
        Closes #17

        #### Context

        Keep the GitHub credential in the daemon during hosted publication.

        #### TL;DR

        Publish ticket commits from the daemon.

        #### Summary

        - Validate and push a ticket branch in daemon-owned staging.

        #### Alternatives

        - Keep worker-side pushes; this leaves GitHub credentials reachable.

        #### Complexity routing

        - Signal: complexity:3
        - Skills used: ce-work -> ce-code-review
        - Rationale: the change crosses agent and daemon boundaries.
        - Adjustment: followed the recommended route.

        #### Docs

        - [x] Docs updated in this PR — GitHub authentication and budget docs

        ## Local tests

        Policy: partial
        Tested head: pending
        Base: pending
        Selection: focused publication tests cover this change.
        - `mix test` -> passed
        """
      },
      Map.new(overrides, fn {key, value} -> {to_string(key), value} end)
    )
  end
end
