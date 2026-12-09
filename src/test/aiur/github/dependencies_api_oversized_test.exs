defmodule Aiur.GitHub.DependenciesApiOversizedTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.{DependenciesApi, ResourceStore}

  @token_cache_key {Aiur.GitHub.Access.Token, :resolved_token}

  setup do
    prev_token = System.get_env("GITHUB_TOKEN")
    prev_cached_token = :persistent_term.get(@token_cache_key, :unset)
    :persistent_term.erase(@token_cache_key)
    System.put_env("GITHUB_TOKEN", "test-gh-token")

    on_exit(fn ->
      restore_env("GITHUB_TOKEN", prev_token)

      case prev_cached_token do
        :unset -> :persistent_term.erase(@token_cache_key)
        token -> :persistent_term.put(@token_cache_key, token)
      end
    end)

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo"
    )

    ResourceStore.reset()
    on_exit(&ResourceStore.reset/0)
    :ok
  end

  defp big_blockers do
    for n <- 1..40 do
      %{
        "id" => n,
        "number" => n,
        "state" => "closed",
        "body" => String.duplicate("x", 20_000),
        "labels" => [%{"name" => "agent:done", "color" => "fff"}]
      }
    end
  end

  test "an oversized blocked_by list is held as a projection and the second read makes no request" do
    key = ResourceStore.key(:issue_blocked_by, "owner", "repo", 3171)
    test_pid = self()

    request_fun = fn _request ->
      send(test_pid, :request)
      {:ok, %{status: 200, body: big_blockers(), headers: []}}
    end

    assert {:ok, full} = DependenciesApi.fetch_blocked_by(3171, request_fun: request_fun)
    assert length(full) == 40
    assert_received :request

    assert [%{"number" => 1, "state" => "closed", "id" => 1, "labels" => [%{"name" => "agent:done"}]} = first | _] =
             ResourceStore.data(key)

    refute Map.has_key?(first, "body")

    assert {:ok, held} = DependenciesApi.fetch_blocked_by(3171, request_fun: request_fun)
    assert length(held) == 40
    refute_received :request
  end
end
