defmodule Aiur.GitHub.Publication.CommentTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.Publication.Comment

  @issue_url "https://api.github.com/repos/test-org/test-repo/issues/17"
  @body "## Agent Workpad\n\nCurrent handoff."

  test "creates a comment on the ticket issue and returns its id" do
    owner = self()

    request_fun = fn request ->
      send(owner, {:comment_request, request})

      case request.method do
        :get ->
          {:ok, %{status: 200, body: []}}

        :post ->
          assert request.url == "#{@issue_url}/comments"
          assert request.body["body"] == @body
          {:ok, %{status: 201, body: comment(42, @body)}}
      end
    end

    assert {:ok, %{"id" => 42, "body" => @body}} =
             Comment.write("17", @body, nil, token: "daemon-token", request_fun: request_fun)

    assert_received {:comment_request, %{caller: "publication_find_issue_comment", freshness: :decision}}
    assert_received {:comment_request, %{caller: "publication_create_issue_comment"}}
  end

  test "updates the daemon Workpad when a fresh continuation has no comment id" do
    owner = self()
    updated_body = @body <> "\n\nNext step."

    request_fun = fn request ->
      send(owner, {:workpad_request, request})

      case request.method do
        :get when request.url == "https://api.github.com/repos/test-org/test-repo/issues/17/comments?per_page=100&sort=created&direction=desc" ->
          {:ok, %{status: 200, body: [comment(42, @body)]}}

        :get ->
          {:ok, %{status: 200, body: comment(42, updated_body)}}

        :patch ->
          {:ok, %{status: 200, body: comment(42, updated_body)}}
      end
    end

    assert {:ok, %{"id" => 42, "body" => ^updated_body}} =
             Comment.write("17", updated_body, nil,
               token: "daemon-token",
               request_fun: request_fun,
               daemon_account: "aiur-daemon[bot]"
             )

    assert_received {:workpad_request, %{caller: "publication_update_issue_comment", body: %{"body" => ^updated_body}}}
    refute_received {:workpad_request, %{caller: "publication_create_issue_comment"}}
  end

  test "updates only a comment belonging to the ticket and verifies the saved body" do
    owner = self()
    updated_body = @body <> "\n\nUpdated."

    request_fun = fn request ->
      send(owner, {:comment_update_request, request})

      case request.method do
        :get -> {:ok, %{status: 200, body: comment(42, updated_body)}}
        :patch -> {:ok, %{status: 200, body: comment(42, updated_body)}}
      end
    end

    assert {:ok, %{"id" => 42, "body" => ^updated_body}} =
             Comment.write("17", updated_body, 42,
               token: "daemon-token",
               request_fun: request_fun,
               daemon_account: "aiur-daemon[bot]"
             )

    assert_received {:comment_update_request, %{caller: "publication_verify_issue_comment", freshness: :decision}}
    assert_received {:comment_update_request, %{caller: "publication_update_issue_comment", body: %{"body" => ^updated_body}}}
  end

  test "does not edit a comment owned by another issue" do
    request_fun = fn request ->
      assert request.method == :get
      {:ok, %{status: 200, body: Map.put(comment(42, @body), "issue_url", "#{@issue_url}/18")}}
    end

    assert {:error, :issue_comment_mismatch} =
             Comment.write("17", @body, 42,
               token: "daemon-token",
               request_fun: request_fun,
               daemon_account: "aiur-daemon[bot]"
             )
  end

  test "does not edit a ticket comment authored by someone else" do
    request_fun = fn request ->
      assert request.method == :get
      {:ok, %{status: 200, body: Map.put(comment(42, @body), "user", %{"login" => "human"})}}
    end

    assert {:error, :issue_comment_author_mismatch} =
             Comment.write("17", @body, 42,
               token: "daemon-token",
               request_fun: request_fun,
               daemon_account: "aiur-daemon[bot]"
             )
  end

  test "a retry after a lost create response reuses the daemon comment" do
    owner = self()
    opts = [token: "daemon-token", daemon_account: "aiur-daemon[bot]"]

    request_fun = fn request ->
      case request.method do
        :get when request.url == "#{@issue_url}/comments?per_page=100&sort=created&direction=desc" ->
          comments = if Process.get(:comment_posted), do: [comment(42, @body)], else: []
          {:ok, %{status: 200, body: comments}}

        :get ->
          {:ok, %{status: 200, body: comment(42, @body)}}

        :post ->
          send(owner, :comment_posted)
          Process.put(:comment_posted, true)
          {:error, :timeout}
      end
    end

    assert {:error, _reason} = Comment.write("17", @body, nil, Keyword.put(opts, :request_fun, request_fun))

    assert {:ok, %{"id" => 42, "body" => @body}} =
             Comment.write("17", @body, nil, Keyword.put(opts, :request_fun, request_fun))

    assert_received :comment_posted
    refute_received :comment_posted
  end

  defp comment(id, body) do
    %{
      "id" => id,
      "body" => body,
      "issue_url" => @issue_url,
      "html_url" => "https://github.com/owner/repo/issues/17#issuecomment-#{id}",
      "updated_at" => "2026-12-03T00:00:00Z",
      "user" => %{"login" => "aiur-daemon[bot]"}
    }
  end
end
