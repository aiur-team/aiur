defmodule Aiur.AgentTools.PublishTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentTools.{Dispatch, Publish}

  @sha String.duplicate("a", 40)

  test "catalog exposes a daemon publication tool" do
    assert "aiur_publish" in Enum.map(Dispatch.tool_specs(), & &1["name"])
  end

  test "valid publication handback reaches the daemon publisher" do
    publisher = fn request ->
      assert request["action"] == "publish"
      assert request["commit_sha"] == @sha
      assert request["base_sha"] == String.duplicate("b", 40)

      {:ok,
       %{
         pull_request: "https://github.com/owner/repo/pull/9",
         number: 9,
         head_sha: @sha,
         branch: "aiur/9-test",
         base: "main"
       }}
    end

    result =
      Publish.execute(
        "aiur_publish",
        %{
          "action" => "publish",
          "commit_sha" => @sha,
          "base_sha" => String.duplicate("b", 40),
          "branch" => "aiur/9-test",
          "title" => "Publish safely",
          "body" => "Summary"
        },
        publisher: publisher
      )

    assert result["success"]
    assert {:ok, output} = Jason.decode(result["output"])
    assert output["pull_request"] == "https://github.com/owner/repo/pull/9"
    assert output["head_sha"] == @sha
    assert output["branch"] == "aiur/9-test"
    assert output["base"] == "main"
  end

  test "rejects a handback without one usable source before calling the publisher" do
    result =
      Publish.execute(
        "aiur_publish",
        %{
          "action" => "publish",
          "base_sha" => @sha,
          "branch" => "aiur/9-test",
          "title" => "title",
          "body" => "body"
        },
        publisher: fn _ -> flunk("invalid source must not reach publication") end
      )

    refute result["success"]
    assert result["output"] =~ "missing_or_invalid_source"
  end

  test "rejects ambiguous handbacks containing both a commit and a patch" do
    result =
      Publish.execute(
        "aiur_publish",
        %{
          "action" => "publish",
          "commit_sha" => @sha,
          "format_patch" => "patch contents",
          "base_sha" => @sha,
          "branch" => "aiur/9-test",
          "title" => "title",
          "body" => "body"
        },
        publisher: fn _ -> flunk("ambiguous source must not reach publication") end
      )

    refute result["success"]
    assert result["output"] =~ "missing_or_invalid_source"
  end

  test "ready action reaches the daemon ready publisher without requiring publish fields" do
    ready_publisher = fn request ->
      assert request == %{
               "action" => "ready",
               "base_sha" => String.duplicate("b", 40),
               "branch" => "aiur/9-test",
               "head_sha" => @sha,
               "pull_request_number" => 9,
               "body" => "Ready body"
             }

      {:ok, %{pull_request: "https://github.com/owner/repo/pull/9", number: 9, ready: true}}
    end

    result =
      Publish.execute(
        "aiur_publish",
        %{
          "action" => "ready",
          "base_sha" => String.duplicate("b", 40),
          "branch" => "aiur/9-test",
          "head_sha" => @sha,
          "pull_request_number" => 9,
          "body" => "Ready body"
        },
        ready_publisher: ready_publisher
      )

    assert result["success"]
    assert result["output"] =~ "ready"
  end

  test "status action routes a ticket PR facts request through the daemon" do
    status_publisher = fn request ->
      assert request == %{"action" => "status", "branch" => "aiur/9-test", "pull_request_number" => 9}
      {:ok, %{number: 9, head_sha: @sha, mergeable: "CONFLICTING", review_decision: "REVIEW_REQUIRED"}}
    end

    result = Publish.execute("aiur_publish", %{"action" => "status", "branch" => "aiur/9-test", "pull_request_number" => 9}, status_publisher: status_publisher)

    assert result["success"]
    assert result["output"] =~ "CONFLICTING"
  end

  test "ready action requires the published head and a positive PR number" do
    result =
      Publish.execute(
        "aiur_publish",
        %{
          "action" => "ready",
          "base_sha" => @sha,
          "branch" => "aiur/9-test",
          "head_sha" => @sha,
          "pull_request_number" => 0
        },
        ready_publisher: fn _ -> flunk("invalid PR number must not reach ready publisher") end
      )

    refute result["success"]
    assert result["output"] =~ "invalid_pull_request_number"
  end

  test "review action routes a daemon-authenticated current-head review" do
    review_publisher = fn request ->
      assert request["action"] == "review"
      assert request["head_sha"] == @sha
      assert request["review_body"] =~ "Agent review at #{@sha}"
      {:ok, %{review: "https://github.com/owner/repo/pull/9#pullrequestreview-1"}}
    end

    result =
      Publish.execute(
        "aiur_publish",
        %{
          "action" => "review",
          "branch" => "aiur/9-test",
          "base_sha" => String.duplicate("b", 40),
          "head_sha" => @sha,
          "pull_request_number" => 9,
          "review_body" => "Agent review at #{@sha}\n\nNo findings.",
          "body" => "## Agent review\n\nReviewed head: #{@sha}\nSkill: ce-code-review\nReview: pending\n"
        },
        review_publisher: review_publisher
      )

    assert result["success"]
    assert result["output"] =~ "pullrequestreview-1"
  end

  test "comment action creates or updates a comment on the current ticket" do
    comment_publisher = fn request ->
      assert request == %{"action" => "comment", "body" => "## Agent Workpad", "comment_id" => 12}
      {:ok, %{id: 12, html_url: "https://github.com/owner/repo/issues/9#issuecomment-12"}}
    end

    result =
      Publish.execute(
        "aiur_publish",
        %{"action" => "comment", "body" => "## Agent Workpad", "comment_id" => 12},
        comment_publisher: comment_publisher
      )

    assert result["success"]
    assert result["output"] =~ "issuecomment-12"
  end

  test "comment action rejects an invalid comment id before reaching the daemon" do
    result =
      Publish.execute(
        "aiur_publish",
        %{"action" => "comment", "body" => "workpad", "comment_id" => 0},
        comment_publisher: fn _ -> flunk("invalid comment id must not reach the publisher") end
      )

    refute result["success"]
    assert result["output"] =~ "invalid_issue_comment_id"
  end
end
