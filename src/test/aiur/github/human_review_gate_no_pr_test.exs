defmodule Aiur.GitHub.HumanReviewGateNoPrTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.HumanReviewGate

  @token_cache_key {Aiur.GitHub.Access.Token, :resolved_token}

  setup do
    prev_token = System.get_env("GITHUB_TOKEN")
    prev_cached = :persistent_term.get(@token_cache_key, :unset)
    :persistent_term.erase(@token_cache_key)
    System.put_env("GITHUB_TOKEN", "test-gh-token")

    on_exit(fn ->
      restore_env("GITHUB_TOKEN", prev_token)

      case prev_cached do
        :unset -> :persistent_term.erase(@token_cache_key)
        token -> :persistent_term.put(@token_cache_key, token)
      end
    end)

    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    Aiur.GitHub.ResourceStore.reset()
    on_exit(fn -> Aiur.GitHub.ResourceStore.reset() end)

    request_fun = fn %{method: :get, url: url} = _req when is_binary(url) -> {:ok, %{status: 200, body: []}} end
    %{request_fun: request_fun}
  end

  defp context(request_fun, commands_fun) do
    %{
      issue_number: "99",
      request_fun: request_fun,
      token: "test-gh-token",
      opts: [open_blocking_commands_fun: commands_fun]
    }
  end

  test "human-review with no open PR and no Command is refused", %{request_fun: rf} do
    assert {:error, {:no_pull_request_for_review, "99"}} =
             HumanReviewGate.verify_human_review_review_threads_clear(context(rf, fn ["99"] -> {:ok, []} end), "human-review")
  end

  test "human-review with no open PR is refused when the Command store is unavailable", %{request_fun: rf} do
    assert {:error, {:no_pull_request_for_review, "99"}} =
             HumanReviewGate.verify_human_review_review_threads_clear(
               context(rf, fn _ -> {:error, :store_unavailable} end),
               "human-review"
             )
  end

  test "human-review with no open PR is allowed while a Command is open", %{request_fun: rf} do
    assert :ok =
             HumanReviewGate.verify_human_review_review_threads_clear(
               context(rf, fn ["99"] -> {:ok, ["cmd-1"]} end),
               "human-review"
             )
  end

  test "non-review states are not gated on a PR", %{request_fun: rf} do
    assert :ok = HumanReviewGate.verify_human_review_review_threads_clear(context(rf, fn _ -> {:ok, []} end), "in-progress")
  end
end
