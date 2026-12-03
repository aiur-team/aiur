defmodule Aiur.GitHub.HumanReviewMergeabilityTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.HumanReviewGate
  alias Aiur.GitHub.Access

  @head String.duplicate("a", 40)

  setup do
    previous_token = System.get_env("GITHUB_TOKEN")
    System.put_env("GITHUB_TOKEN", "test-gh-token")
    on_exit(fn -> restore_env("GITHUB_TOKEN", previous_token) end)
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    :ok
  end

  test "a current conflict is rejected even when base ancestry is reported ahead" do
    fallback = fn req ->
      body = Map.get(req, :body) || %{}
      query = body["query"]

      cond do
        req.method == :get and req.url =~ "/pulls?" ->
          {:ok,
           %{
             status: 200,
             body: [
               %{
                 "number" => 77,
                 "body" => local_tests_body(),
                 "base" => %{"repo" => %{"full_name" => "owner/repo"}},
                 "head" => %{"ref" => "aiur/42", "sha" => @head, "repo" => %{"full_name" => "owner/repo"}}
               }
             ]
           }}

        req.method == :get and req.url =~ "/compare/main...#{@head}" ->
          {:ok, %{status: 200, body: %{"status" => "ahead"}}}

        req.method == :post and is_binary(query) and query =~ "AiurHumanReviewHandoffMergeability" ->
          {:ok, %{status: 200, body: %{"data" => %{"repository" => %{"pullRequest" => %{"headRefOid" => @head, "mergeable" => "CONFLICTING"}}}}}}

        req.method == :post and is_binary(query) and query =~ "AiurViewerLogin" ->
          {:ok, %{status: 200, body: %{"data" => %{"viewer" => %{"login" => "aiur-bot"}}}}}

        req.method == :post and is_binary(query) and query =~ "AiurUnaddressedReviewThreads" ->
          {:ok, %{status: 200, body: %{"data" => %{"repository" => %{"pullRequest" => %{"reviewThreads" => %{"pageInfo" => %{"hasNextPage" => false}, "nodes" => []}}}}}}}

        true ->
          flunk("unexpected request #{req.method} #{req.url}")
      end
    end

    assert {:ok, token} = Access.require_token()

    assert {:error, {:stale_review_base, %{pr_number: 77, head_sha: @head}}} =
             HumanReviewGate.verify_human_review_review_threads_clear(
               %{issue_number: "42", request_fun: fallback, token: token, opts: [bot_account: "aiur-bot"]},
               "human-review"
             )
  end

  defp local_tests_body do
    "## Local tests\n\nPolicy: partial\nTested head: #{@head}\nBase: main @ #{String.duplicate("c", 40)}\nSelection: focused gate coverage\n- `mix test` -> passed\n"
  end
end
