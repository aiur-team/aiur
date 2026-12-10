defmodule Aiur.GitHub.PullRequests.CreateTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.PullRequests.Create

  @sha String.duplicate("a", 40)

  test "creates a draft PR through the budgeted transport and verifies the pushed head" do
    owner = self()
    verified_pr = Map.merge(pr(), %{"body" => "Closes #17"})
    get_count = :atomics.new(1, [])

    request_fun = fn request ->
      send(owner, {:request, request})

      case request.method do
        :get ->
          if :atomics.add_get(get_count, 1, 1) == 1,
            do: {:ok, %{status: 200, body: []}},
            else: {:ok, %{status: 200, body: [verified_pr]}}

        :post ->
          {:ok, %{status: 201, body: verified_pr}}
      end
    end

    assert {:ok, %{"number" => 17, "html_url" => "https://github.com/owner/repo/pull/17"}} =
             Create.create(@sha, "aiur/17-task", "main", "Publish", "Closes #17", token: "machine-user", request_fun: request_fun)

    assert_received {:request, %{method: :get, caller: "publication_find_pull_request", token: "machine-user", url: url}}
    assert url =~ "head=test-org%3Aaiur%2F17-task"
    refute url =~ "base="
    assert_received {:request, %{method: :post, caller: "publication_create_pull_request", body: body}}
    assert body == %{"title" => "Publish", "head" => "aiur/17-task", "base" => "main", "body" => "Closes #17", "draft" => true}
    assert_received {:request, %{method: :get, caller: "publication_find_pull_request"}}
  end

  test "reuses a PR only when GitHub reports the requested commit head" do
    request_fun = fn request ->
      case request.caller do
        "publication_find_pull_request" -> {:ok, %{status: 200, body: [Map.merge(pr(), %{"body" => "body", "title" => "Publish"})]}}
        "publication_verify_pull_request" -> {:ok, %{status: 200, body: Map.merge(pr(), %{"body" => "body", "title" => "Publish"})}}
      end
    end

    assert {:ok, _} = Create.create(@sha, "aiur/17-task", "main", "Publish", "body", token: "machine-user", request_fun: request_fun)

    mismatch_fun = fn _request -> {:ok, %{status: 200, body: [%{pr() | "head" => %{"sha" => String.duplicate("b", 40)}}]}} end
    assert {:error, :pull_request_head_mismatch} = Create.create(@sha, "aiur/17-task", "main", "Publish", "body", token: "machine-user", request_fun: mismatch_fun)
  end

  test "finds an existing PR on a later page" do
    owner = self()
    existing_pr = Map.merge(pr(), %{"title" => "Publish", "body" => "body"})
    next_url = "https://api.github.com/repos/test-org/test-repo/pulls?page=2"

    request_fun = fn request ->
      send(owner, {:request, request})

      case {request.caller, request.url} do
        {"publication_find_pull_request", ^next_url} ->
          {:ok, %{status: 200, body: [existing_pr]}}

        {"publication_find_pull_request", _url} ->
          {:ok, %{status: 200, body: [], headers: [{"link", "<#{next_url}>; rel=\"next\""}]}}

        {"publication_verify_pull_request", _url} ->
          {:ok, %{status: 200, body: existing_pr}}
      end
    end

    assert {:ok, ^existing_pr} =
             Create.create(@sha, "aiur/17-task", "main", "Publish", "body",
               token: "machine-user",
               request_fun: request_fun
             )

    assert_received {:request, %{method: :get, caller: "publication_find_pull_request", url: url}}
    assert url =~ "per_page=100"
    assert_received {:request, %{method: :get, url: ^next_url, caller: "publication_find_pull_request"}}
    assert_received {:request, %{method: :get, caller: "publication_verify_pull_request"}}
    refute_received {:request, %{method: :post, caller: "publication_create_pull_request"}}
  end

  test "updates an existing PR body and verifies the stored body after patch" do
    owner = self()
    old_pr = Map.merge(pr(), %{"title" => "Old title", "body" => "old body"})
    updated_pr = Map.merge(pr(), %{"title" => "Publish", "body" => "new body"})

    request_fun = fn request ->
      send(owner, {:request, request})

      case request.caller do
        "publication_find_pull_request" -> {:ok, %{status: 200, body: [old_pr]}}
        "publication_update_pull_request" -> {:ok, %{status: 200, body: updated_pr}}
        "publication_verify_pull_request" -> {:ok, %{status: 200, body: updated_pr}}
      end
    end

    assert {:ok, ^updated_pr} =
             Create.create(@sha, "aiur/17-task", "main", "Publish", "new body",
               token: "machine-user",
               request_fun: request_fun
             )

    assert_received {:request, %{method: :get, caller: "publication_find_pull_request"}}

    assert_received {:request,
                     %{
                       method: :patch,
                       caller: "publication_update_pull_request",
                       body: %{"title" => "Publish", "body" => "new body"}
                     }}

    assert_received {:request, %{method: :get, caller: "publication_verify_pull_request"}}
  end

  test "refuses to reuse a ticket branch PR whose base differs from the authorized base" do
    other_base = Map.put(pr(), "base", %{"ref" => "release"})

    request_fun = fn _request -> {:ok, %{status: 200, body: [other_base]}} end

    assert {:error, :pull_request_base_mismatch} =
             Create.create(@sha, "aiur/17-task", "main", "Publish", "body",
               token: "machine-user",
               request_fun: request_fun
             )
  end

  test "verifies the base again after creating a PR" do
    owner = self()
    wrong_base = Map.put(pr(), "base", %{"ref" => "release"})
    get_count = :atomics.new(1, [])

    request_fun = fn request ->
      send(owner, {:request, request})

      case request.method do
        :get ->
          if :atomics.add_get(get_count, 1, 1) == 1,
            do: {:ok, %{status: 200, body: []}},
            else: {:ok, %{status: 200, body: [wrong_base]}}

        :post ->
          {:ok, %{status: 201, body: pr()}}
      end
    end

    assert {:error, :pull_request_base_mismatch} =
             Create.create(@sha, "aiur/17-task", "main", "Publish", "body", token: "machine-user", request_fun: request_fun)
  end

  test "verifies the base again after updating an existing PR" do
    old_pr = Map.merge(pr(), %{"title" => "Old title", "body" => "old body"})
    updated_pr = Map.merge(pr(), %{"title" => "Publish", "body" => "new body"})
    wrong_base = Map.put(updated_pr, "base", %{"ref" => "release"})

    request_fun = fn request ->
      case request.caller do
        "publication_find_pull_request" -> {:ok, %{status: 200, body: [old_pr]}}
        "publication_update_pull_request" -> {:ok, %{status: 200, body: updated_pr}}
        "publication_verify_pull_request" -> {:ok, %{status: 200, body: wrong_base}}
      end
    end

    assert {:error, :pull_request_base_mismatch} =
             Create.create(@sha, "aiur/17-task", "main", "Publish", "new body", token: "machine-user", request_fun: request_fun)
  end

  defp pr do
    %{"number" => 17, "html_url" => "https://github.com/owner/repo/pull/17", "head" => %{"sha" => @sha}, "base" => %{"ref" => "main"}}
  end
end
