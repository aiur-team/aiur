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

  test "imports the current commit, pushes its ticket branch, and creates a draft PR", %{
    tmp_dir: root
  } do
    head_sha = String.duplicate("c", 40)
    staging_root = Path.join(root, "staging")
    owner = self()

    sidecar_runner = fn received ->
      send(owner, {:publication_request, received})
      {:ok, head_sha}
    end

    create_fun = fn received_sha, branch, base, title, body, opts ->
      send(owner, {:create_pr, received_sha, branch, base, title, body, opts})
      {:ok, %{"number" => 17, "html_url" => "https://github.com/owner/repo/pull/17"}}
    end

    assert {:ok,
            %{
              pull_request: "https://github.com/owner/repo/pull/17",
              head_sha: ^head_sha,
              branch: "aiur/17-ticket",
              base: "main"
            }} =
             Publication.publish(
               %{identifier: "17"},
               "/workspace",
               nil,
               request(base_sha: @base_sha, commit_sha: head_sha),
               repo: "owner/repo",
               base_branch: "main",
               daemon_token: "daemon-credential",
               staging_root: staging_root,
               sidecar_runner: sidecar_runner,
               create_fun: create_fun
             )

    assert_received {:publication_request, %{branch: "aiur/17-ticket", base_sha: @base_sha, commit_sha: ^head_sha}}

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
               git_command: fn _git, _args, _opts ->
                 flunk("invalid branch must not reach git")
               end
             )
  end

  test "refuses publication after ownership moved before running git" do
    assert {:error, :ownership_moved} =
             Publication.publish(
               %{identifier: "17"},
               "/workspace",
               nil,
               request([]),
               repo: "owner/repo",
               daemon_token: "machine-user",
               ownership_enabled?: true,
               ownership_fence: fn "17" -> {:moved, %{state: "owned"}} end,
               sidecar_runner: fn _ -> flunk("moved ownership must stop publication") end
             )
  end

  test "rejects an invalid PR body before pushing the branch" do
    assert {:error, {:invalid_pull_request_body, _errors}} =
             Publication.publish(
               %{identifier: "17"},
               "/workspace",
               nil,
               request(body: "not a PR template"),
               repo: "owner/repo",
               daemon_token: "machine-user",
               sidecar_runner: fn _ -> flunk("invalid body must be rejected before push") end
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

    assert {:error, :base_commit_changed} =
             Publication.publish(
               issue,
               "/workspace",
               nil,
               request(base_sha: String.duplicate("b", 40)),
               repo: "owner/repo",
               daemon_token: "machine-user",
               sidecar_runner: fn request ->
                 assert request.base_sha == String.duplicate("b", 40)
                 assert request.authorized_base_sha == @sha
                 {:error, :base_commit_changed}
               end
             )
  end

  test "rejects an older workspace commit instead of publishing incomplete work" do
    older_sha = @sha
    current_sha = String.duplicate("b", 40)

    assert {:error, :workspace_commit_mismatch} =
             Publication.publish(
               %{identifier: "17"},
               "/workspace",
               nil,
               request(commit_sha: older_sha),
               repo: "owner/repo",
               daemon_token: "machine-user",
               sidecar_runner: fn _request -> {:error, :workspace_commit_mismatch} end
             )

    assert current_sha != older_sha
  end

  test "marks only the open ticket PR with the authorized base and published head ready" do
    owner = self()
    head_sha = String.duplicate("c", 40)

    body = ready_body(head_sha)

    ready_fun = fn number, branch, base, base_sha, requested_head, request_body, opts ->
      send(owner, {:ready_pr, number, branch, base, base_sha, requested_head, request_body, opts})
      {:ok, %{"number" => number, "html_url" => "https://github.com/owner/repo/pull/#{number}"}}
    end

    assert {:ok, %{ready: true, number: 17, head: ^head_sha}} =
             Publication.mark_ready(
               %{identifier: "17"},
               "/workspace",
               nil,
               %{
                 "branch" => "aiur/17-ticket",
                 "base_sha" => @base_sha,
                 "head_sha" => head_sha,
                 "pull_request_number" => 17,
                 "body" => body
               },
               repo: "owner/repo",
               base_branch: "main",
               daemon_token: "daemon-credential",
               ready_fun: ready_fun
             )

    assert_received {:ready_pr, 17, "aiur/17-ticket", "main", @base_sha, ^head_sha, ^body, opts}
    assert opts[:token] == "daemon-credential"
  end

  test "submits a current-head review through the daemon publisher and validates its PR receipt" do
    head_sha = String.duplicate("c", 40)
    review_body = "Agent review at #{head_sha}\n\nNo findings."

    body =
      ready_body(head_sha)
      |> String.replace("## Local tests\n\n", "## Agent review\n\nReviewed head: #{head_sha}\nSkill: ce-code-review\nReview: pending\n\n## Local tests\n\n")

    review_fun = fn number, branch, base, requested_head, requested_review, requested_body, opts ->
      assert {number, branch, base, requested_head, requested_review, requested_body} ==
               {17, "aiur/17-ticket", "main", head_sha, review_body, body}

      assert opts[:token] == "daemon-credential"
      {:ok, %{"html_url" => "https://github.com/owner/repo/pull/17#pullrequestreview-1"}}
    end

    assert {:ok, result} =
             Publication.submit_review(
               %{identifier: "17"},
               %{
                 "branch" => "aiur/17-ticket",
                 "base_sha" => @base_sha,
                 "head_sha" => head_sha,
                 "pull_request_number" => 17,
                 "review_body" => review_body,
                 "body" => body
               },
               repo: "owner/repo",
               base_branch: "main",
               daemon_token: "daemon-credential",
               review_fun: review_fun
             )

    assert result.review == "https://github.com/owner/repo/pull/17#pullrequestreview-1"
  end

  test "refuses to mark a PR ready without passing pre-pr evidence" do
    head_sha = String.duplicate("c", 40)
    body = ready_body(head_sha) |> String.replace(~r/--- aiur pre-pr result ---.*?--- end aiur pre-pr result ---\n\n/s, "")

    assert {:error, :missing_passing_pre_pr} =
             Aiur.PrePrEvidence.verify_ready("aiur-team/aiur", body, head_sha)

    assert {:error, :missing_passing_pre_pr} =
             Publication.mark_ready(
               %{identifier: "17"},
               "/workspace",
               nil,
               %{
                 "branch" => "aiur/17-ticket",
                 "base_sha" => @base_sha,
                 "head_sha" => head_sha,
                 "pull_request_number" => 17,
                 "body" => body
               },
               repo: "aiur-team/aiur",
               base_branch: "main",
               daemon_token: "daemon-credential",
               ready_fun: fn _number, _branch, _base, _base_sha, _head_sha, _body, _opts ->
                 flunk("missing pre-pr evidence must not reach GitHub")
               end
             )
  end

  test "removes private staging after a sidecar timeout", %{tmp_dir: root} do
    staging_root = Path.join(root, "staging")

    assert {:error, :publication_git_timeout} =
             Publication.publish(
               %{identifier: "17"},
               "/workspace",
               nil,
               request([]),
               repo: "owner/repo",
               base_branch: "main",
               daemon_token: "daemon-credential",
               staging_root: staging_root,
               sidecar_runner: fn _request -> {:error, :publication_git_timeout} end
             )

    assert File.ls!(staging_root) == []
  end

  test "refuses to mark a PR ready when its branch belongs to another issue" do
    assert {:error, :invalid_ticket_branch} =
             Publication.mark_ready(
               %{identifier: "17"},
               "/workspace",
               nil,
               %{
                 "branch" => "aiur/18-other",
                 "base_sha" => @base_sha,
                 "head_sha" => @sha,
                 "pull_request_number" => 18
               },
               repo: "owner/repo",
               daemon_token: "machine-user",
               ready_fun: fn _number, _branch, _base, _base_sha, _head_sha, _body, _opts ->
                 flunk("wrong ticket branch must not reach GitHub")
               end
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

  defp ready_body(head_sha) do
    request(base_sha: @base_sha, commit_sha: head_sha)["body"]
    |> String.replace("Tested head: pending", "Tested head: #{head_sha}")
    |> String.replace("Base: pending", "Base: main @ #{@base_sha}")
    |> String.replace(
      "## Local tests\n\n",
      "## Local tests\n\n--- aiur pre-pr result ---\nHead SHA: #{head_sha}\nResult: PASS\nPASS lint-guards\n--- end aiur pre-pr result ---\n\n"
    )
  end
end
