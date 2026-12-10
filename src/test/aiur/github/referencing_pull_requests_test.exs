defmodule Aiur.GitHub.ReferencingPullRequestsTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.ReferencingPullRequests

  @token_cache_key {Aiur.GitHub.Access.Token, :resolved_token}

  setup do
    previous = System.get_env("GITHUB_TOKEN")
    cached = :persistent_term.get(@token_cache_key, :unset)
    :persistent_term.erase(@token_cache_key)
    System.put_env("GITHUB_TOKEN", "test-gh-token")

    on_exit(fn ->
      restore_env("GITHUB_TOKEN", previous)
      if cached == :unset, do: :persistent_term.erase(@token_cache_key), else: :persistent_term.put(@token_cache_key, cached)
    end)

    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
  end

  test "keeps same-repository pull requests in every state" do
    event = fn number, state, merged, repo ->
      %{"event" => "cross-referenced", "source" => %{"issue" => %{"number" => number, "state" => state, "pull_request" => %{"merged_at" => merged}, "repository" => %{"full_name" => repo}}}}
    end

    events = [event.(1, "closed", "2026-01-01", "owner/repo"), event.(2, "closed", nil, "owner/repo"), event.(3, "open", nil, "other/repo"), %{"event" => "labeled"}]
    request = fn _ -> {:ok, %{status: 200, body: events}} end

    assert {:ok, [%{number: 1, state: :merged}, %{number: 2, state: :closed}]} = ReferencingPullRequests.list("11", request_fun: request)
  end
end
