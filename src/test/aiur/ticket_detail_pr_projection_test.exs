defmodule Aiur.TicketDetail.PRProjectionTest do
  use ExUnit.Case, async: true

  alias Aiur.TicketDetail.PRProjection

  test "current primary PR takes precedence over older merged rounds" do
    snapshot = %{destinations: %{primary_pull_request: %{number: 667, url: "https://github.com/o/r/pull/667", state: "open", draft?: false}}}
    merges = [%{number: 666, url: "https://github.com/o/r/pull/666", head_sha: "abc", merged_at: nil, merge_commit_sha: "def"}]

    assert %{"number" => 667, "state" => "open", "draft" => false} = PRProjection.primary(snapshot, merges)
  end

  test "latest merged PR is the fallback when there is no current primary PR" do
    merges = [
      %{number: 666, url: "https://github.com/o/r/pull/666", head_sha: "abc", merged_at: nil, merge_commit_sha: "def"},
      %{number: 667, url: "https://github.com/o/r/pull/667", head_sha: "ghi", merged_at: nil, merge_commit_sha: "jkl"}
    ]

    assert %{"number" => 667, "state" => "merged", "merge_commit_sha" => "jkl"} = PRProjection.primary(%{}, merges)
  end
end
