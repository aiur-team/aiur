defmodule Aiur.AgentTools.PublishTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentTools.{Dispatch, Publish}

  @sha String.duplicate("a", 40)

  test "catalog exposes a daemon publication tool" do
    assert "aiur_publish" in Enum.map(Dispatch.tool_specs(), & &1["name"])
  end

  test "valid publication handback reaches the daemon publisher" do
    publisher = fn request ->
      assert request["commit_sha"] == @sha
      assert request["base_sha"] == String.duplicate("b", 40)
      {:ok, %{pull_request: "https://github.com/owner/repo/pull/9", number: 9}}
    end

    result =
      Publish.execute(
        "aiur_publish",
        %{
          "commit_sha" => @sha,
          "base_sha" => String.duplicate("b", 40),
          "branch" => "aiur/9-test",
          "title" => "Publish safely",
          "body" => "Summary"
        },
        publisher: publisher
      )

    assert result["success"]
    assert result["output"] =~ "https://github.com/owner/repo/pull/9"
  end

  test "rejects a handback without one usable source before calling the publisher" do
    result =
      Publish.execute("aiur_publish", %{"base_sha" => @sha, "branch" => "aiur/9-test", "title" => "title", "body" => "body"}, publisher: fn _ -> flunk("invalid source must not reach publication") end)

    refute result["success"]
    assert result["output"] =~ "missing_or_invalid_source"
  end

  test "rejects ambiguous handbacks containing both a commit and a patch" do
    result =
      Publish.execute(
        "aiur_publish",
        %{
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
end
