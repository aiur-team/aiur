defmodule Aiur.GitHub.PullRequests.ReviewTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.Config
  alias Aiur.GitHub.PullRequests.Review

  @head String.duplicate("a", 40)

  test "submits and verifies a current-head comment review, then records its URL in the PR body" do
    owner = self()
    review_body = "Agent review at #{@head}\n\nNo findings."
    pr_body = "## Agent review\n\nReviewed head: #{@head}\nSkill: ce-code-review\nReview: pending\n"
    review_url = "https://github.com/owner/repo/pull/17#pullrequestreview-7"
    final_body = String.replace(pr_body, "Review: pending", "Review: #{review_url}")

    request_fun = fn request ->
      send(owner, {:review_request, request})

      case {request.method, request.caller} do
        {:get, "publication_verify_review_pull_request"} ->
          {:ok, %{status: 200, body: pull_request(final_body)}}

        {:get, "publication_find_agent_review"} ->
          {:ok, %{status: 200, body: []}}

        {:post, "publication_submit_agent_review"} ->
          assert request.body == %{"body" => review_body, "event" => "COMMENT", "commit_id" => @head}
          {:ok, %{status: 200, body: review(review_body, review_url)}}

        {:patch, "publication_attach_agent_review"} ->
          assert request.body == %{"body" => final_body}
          {:ok, %{status: 200, body: %{"body" => final_body}}}
      end
    end

    assert {:ok, %{"html_url" => ^review_url, "updated_body" => ^final_body}} =
             Review.submit(17, "aiur/17-ticket", "main", @head, review_body, pr_body,
               token: "daemon-token",
               request_fun: request_fun
             )

    assert_received {:review_request, %{caller: "publication_verify_review_pull_request"}}
    assert_received {:review_request, %{caller: "publication_find_agent_review", freshness: :decision}}
    assert_received {:review_request, %{caller: "publication_submit_agent_review"}}
    assert_received {:review_request, %{caller: "publication_attach_agent_review"}}
  end

  test "retry reuses the matching review after body attachment failed" do
    review_body = "Agent review at #{@head}\n\nNo findings."
    pr_body = "## Agent review\n\nReviewed head: #{@head}\nSkill: ce-code-review\nReview: pending\n"
    review_url = "https://github.com/owner/repo/pull/17#pullrequestreview-7"
    final_body = String.replace(pr_body, "Review: pending", "Review: #{review_url}")
    owner = self()

    request_fun = fn request ->
      send(owner, {:retry_request, request})

      case {request.method, request.caller} do
        {:get, "publication_verify_review_pull_request"} ->
          {:ok, %{status: 200, body: pull_request(final_body)}}

        {:get, "publication_find_agent_review"} ->
          {:ok, %{status: 200, body: [review(review_body, review_url)]}}

        {:patch, "publication_attach_agent_review"} ->
          {:ok, %{status: 200, body: %{"body" => final_body}}}

        {:post, "publication_submit_agent_review"} ->
          flunk("retry must reuse the current-head review")
      end
    end

    assert {:ok, %{"html_url" => ^review_url, "updated_body" => ^final_body}} =
             Review.submit(17, "aiur/17-ticket", "main", @head, review_body, pr_body,
               token: "daemon-token",
               request_fun: request_fun
             )

    assert_received {:retry_request, %{caller: "publication_find_agent_review"}}
    refute_received {:retry_request, %{caller: "publication_submit_agent_review"}}
  end

  test "does not submit a review for a moved PR head" do
    request_fun = fn _request -> {:ok, %{status: 200, body: put_in(pull_request("body"), ["head", "sha"], String.duplicate("b", 40))}} end

    assert {:error, :pull_request_head_mismatch} =
             Review.submit(17, "aiur/17-ticket", "main", @head, "review", "body",
               token: "daemon-token",
               request_fun: request_fun
             )
  end

  test "refuses to review a fork PR even when its branch and head match" do
    request_fun = fn _request ->
      {:ok, %{status: 200, body: put_in(pull_request("body"), ["head", "repo", "full_name"], "attacker/repo")}}
    end

    assert {:error, :pull_request_head_repository_mismatch} =
             Review.submit(17, "aiur/17-ticket", "main", @head, "review", "body", token: "daemon-token", request_fun: request_fun)
  end

  defp pull_request(body) do
    %{
      "number" => 17,
      "state" => "open",
      "body" => body,
      "user" => %{"login" => "aiur-app"},
      "head" => %{"ref" => "aiur/17-ticket", "sha" => @head, "repo" => %{"full_name" => Config.repo()}},
      "base" => %{"ref" => "main"}
    }
  end

  defp review(body, url) do
    %{
      "state" => "COMMENTED",
      "commit_id" => @head,
      "body" => body,
      "html_url" => url,
      "user" => %{"login" => "aiur-app"}
    }
  end
end
