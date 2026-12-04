defmodule Aiur.GitHub.PullRequests.ReadyTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.Config
  alias Aiur.GitHub.PullRequests.Ready

  @sha String.duplicate("a", 40)
  @base_sha String.duplicate("b", 40)

  test "marks the matching draft ready and verifies the current PR state" do
    owner = self()
    count = :atomics.new(1, [])
    body = "refreshed body"

    request_fun = fn request ->
      send(owner, {:ready_request, request})

      case request.method do
        :get ->
          read = :atomics.add_get(count, 1, 1)
          current = pull_request(read < 3)

          current =
            if read == 1,
              do: Map.put(current, "body", "stale body"),
              else: Map.put(current, "body", body)

          {:ok, %{status: 200, body: current}}

        :patch ->
          {:ok, %{status: 200, body: Map.put(pull_request(true), "body", body)}}

        :post ->
          flunk("ready transition must use GraphQL")
      end
    end

    graphql_fun = fn _request_fun, token, query, variables, opts ->
      assert token == "daemon-token"
      assert query =~ "markPullRequestReadyForReview"
      assert variables == %{"id" => "PR_node"}
      assert opts[:caller] == "publication_mark_pr_ready"
      send(owner, :ready_graphql)
      {:ok, %{"data" => %{"markPullRequestReadyForReview" => %{"pullRequest" => %{"id" => "PR_node", "number" => 17, "url" => "https://github.com/owner/repo/pull/17", "isDraft" => false}}}}}
    end

    assert {:ok, %{"number" => 17, "html_url" => "https://github.com/owner/repo/pull/17"}} =
             Ready.mark_ready(17, "aiur/17-task", "main", @base_sha, @sha, body,
               token: "daemon-token",
               request_fun: request_fun,
               graphql_fun: graphql_fun
             )

    assert_received {:ready_request,
                     %{
                       method: :get,
                       caller: "publication_verify_ready_pull_request",
                       token: "daemon-token",
                       freshness: :decision
                     }}

    assert_received {:ready_request,
                     %{
                       method: :patch,
                       caller: "publication_update_ready_pull_request",
                       body: %{"body" => ^body}
                     }}

    assert_received :ready_graphql

    assert_received {:ready_request, %{method: :get, caller: "publication_verify_ready_pull_request"}}

    assert_received {:ready_request, %{method: :get, caller: "publication_verify_ready_pull_request"}}
  end

  test "marks a pull request ready when the tested base is an ancestor of the moved base" do
    moved_base = String.duplicate("c", 40)

    request_fun = fn request ->
      if String.contains?(request.url, "/compare/") do
        assert request.caller == "publication_verify_base_ancestry"
        assert request.freshness == :decision
        {:ok, %{status: 200, body: %{"status" => "ahead"}}}
      else
        {:ok, %{status: 200, body: Map.put(pull_request(not Process.get(:ready_transitioned?, false), moved_base), "body", "body")}}
      end
    end

    graphql_fun = fn _request_fun, _token, _query, _variables, _opts ->
      Process.put(:ready_transitioned?, true)
      {:ok, %{"data" => %{"markPullRequestReadyForReview" => %{"pullRequest" => %{"isDraft" => false, "number" => 17, "url" => "https://github.com/owner/repo/pull/17"}}}}}
    end

    assert {:ok, _pr} =
             Ready.mark_ready(17, "aiur/17-task", "main", @base_sha, @sha, "body",
               token: "daemon-token",
               request_fun: request_fun,
               graphql_fun: graphql_fun
             )
  end

  test "refuses ready when the tested base is not in the current base history" do
    moved_base = String.duplicate("c", 40)

    request_fun = fn request ->
      if String.contains?(request.url, "/compare/") do
        {:ok, %{status: 200, body: %{"status" => "diverged"}}}
      else
        {:ok, %{status: 200, body: pull_request(true, moved_base)}}
      end
    end

    assert {:error, :pull_request_base_changed} =
             Ready.mark_ready(17, "aiur/17-task", "main", @base_sha, @sha, "body",
               token: "daemon-token",
               request_fun: request_fun
             )
  end

  test "reuses a matching PR that is already ready without posting again" do
    request_fun = fn request ->
      assert request.method == :get
      {:ok, %{status: 200, body: Map.put(pull_request(false), "body", "body")}}
    end

    assert {:ok, _pr} =
             Ready.mark_ready(17, "aiur/17-task", "main", @base_sha, @sha, "body",
               token: "daemon-token",
               request_fun: request_fun
             )
  end

  test "refuses to mark a fork PR ready even when its branch and head match" do
    request_fun = fn _request ->
      {:ok, %{status: 200, body: put_in(pull_request(true), ["head", "repo", "full_name"], "attacker/repo")}}
    end

    assert {:error, :pull_request_head_repository_mismatch} =
             Ready.mark_ready(17, "aiur/17-task", "main", @base_sha, @sha, "body", token: "daemon-token", request_fun: request_fun)
  end

  defp pull_request(draft, base_sha \\ @base_sha) do
    %{
      "number" => 17,
      "node_id" => "PR_node",
      "html_url" => "https://github.com/owner/repo/pull/17",
      "state" => "open",
      "draft" => draft,
      "head" => %{"ref" => "aiur/17-task", "sha" => @sha, "repo" => %{"full_name" => Config.repo()}},
      "base" => %{"ref" => "main", "sha" => base_sha}
    }
  end
end
