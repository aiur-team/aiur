defmodule Aiur.GitHub.Client.IssueCommentPaginationTest do
  use Aiur.TestSupport

  import Aiur.GitHub.ClientTestSupport

  alias Aiur.GitHub.Client

  setup do
    setup_client()
  end

  test "a full comment page keeps no ETag because a new comment can create the next page" do
    parent = self()
    comments = [%{"id" => 10}, %{"id" => 11}]

    request = fn call ->
      send(parent, {:comment_request, Map.get(call, :etag)})
      {:ok, %{status: 200, body: comments, headers: [{"etag", "full-page"}]}}
    end

    assert {:ok, ^comments, nil} = Client.fetch_issue_comments_conditional(37, per_page: 2, request_fun: request)
    assert_received {:comment_request, nil}
  end
end
