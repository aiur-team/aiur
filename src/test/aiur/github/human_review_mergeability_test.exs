defmodule Aiur.GitHub.HumanReviewMergeabilityTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.Access
  alias Aiur.GitHub.HumanReviewGate

  @head String.duplicate("a", 40)

  setup do
    previous_token = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "test-gh-token")
    on_exit(fn -> restore_env("GITHUB_TOKEN", previous_token) end)
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    :ok
  end

  test "a current conflict is rejected even when base ancestry is reported ahead" do
    assert {:error, {:stale_review_base, %{pr_number: 77, head_sha: @head}}} = verify_handoff(request_fun({:ok, @head, "CONFLICTING"}))
  end

  test "a mismatched current head fails closed" do
    assert {:error, :review_base_ancestry_unavailable} = verify_handoff(request_fun({:ok, String.duplicate("b", 40), "CONFLICTING"}))
  end

  test "a failed current mergeability read fails closed" do
    assert {:error, {:github, :timeout, %{reason: :timeout}}} = verify_handoff(request_fun({:error, :timeout}))
  end

  defp verify_handoff(request_fun) do
    assert {:ok, token} = Access.require_token()

    HumanReviewGate.verify_human_review_review_threads_clear(
      %{issue_number: "42", request_fun: request_fun, token: token, opts: [bot_account: "aiur-bot"]},
      "human-review"
    )
  end

  defp request_fun(mergeability_result) do
    fn req -> respond(req, mergeability_result) end
  end

  defp respond(%{method: :get} = req, result), do: respond_get(req.url, result)
  defp respond(%{method: :post, body: body} = req, result), do: respond_post(req.url, body["query"], result)
  defp respond(req, _result), do: flunk("unexpected request #{req.method} #{req.url}")

  defp respond_get(url, _result) when is_binary(url) do
    cond do
      String.contains?(url, "/pulls?") ->
        {:ok, %{status: 200, body: [open_pr()]}}

      String.contains?(url, "/compare/main...#{@head}") ->
        {:ok, %{status: 200, body: %{"status" => "ahead"}}}

      true ->
        flunk("unexpected GET #{url}")
    end
  end

  defp respond_post(url, query, result) when is_binary(query) do
    cond do
      query =~ "AiurHumanReviewHandoffMergeability" ->
        mergeability_response(result)

      query =~ "AiurViewerLogin" ->
        {:ok, %{status: 200, body: %{"data" => %{"viewer" => %{"login" => "aiur-bot"}}}}}

      query =~ "AiurUnaddressedReviewThreads" ->
        {:ok, %{status: 200, body: %{"data" => %{"repository" => %{"pullRequest" => %{"reviewThreads" => %{"pageInfo" => %{"hasNextPage" => false}, "nodes" => []}}}}}}}

      true ->
        flunk("unexpected POST #{url}")
    end
  end

  defp respond_post(url, _query, _result), do: flunk("unexpected POST #{url}")

  defp mergeability_response({:ok, head, status}) do
    {:ok, %{status: 200, body: %{"data" => %{"repository" => %{"pullRequest" => %{"headRefOid" => head, "mergeable" => status}}}}}}
  end

  defp mergeability_response({:error, reason}), do: {:error, reason}

  defp open_pr do
    %{
      "number" => 77,
      "body" => local_tests_body(),
      "base" => %{"repo" => %{"full_name" => "owner/repo"}},
      "head" => %{"ref" => "aiur/42", "sha" => @head, "repo" => %{"full_name" => "owner/repo"}}
    }
  end

  defp local_tests_body do
    "## Local tests\n\nPolicy: partial\nTested head: #{@head}\nBase: main @ #{String.duplicate("c", 40)}\nSelection: focused gate coverage\n- `mix test` -> passed\n"
  end
end
