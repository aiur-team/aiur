defmodule Aiur.GitHub.IssueCloseTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.IssueClose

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

  test "closes with the duplicate reason" do
    test = self()

    request = fn req ->
      send(test, {:request, req})
      {:ok, %{status: 200}}
    end

    assert IssueClose.as_duplicate("11", request_fun: request) == :ok
    assert_received {:request, %{method: :patch, body: %{"state" => "closed", "state_reason" => "duplicate"}}}
  end
end
