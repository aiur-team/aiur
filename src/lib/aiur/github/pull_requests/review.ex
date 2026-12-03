defmodule Aiur.GitHub.PullRequests.Review do
  @moduledoc "Submits and verifies a current-head COMMENT review through the daemon credential."

  alias Aiur.GitHub.Access

  @spec submit(pos_integer(), String.t(), String.t(), String.t(), String.t(), String.t(), keyword()) ::
          {:ok, map()} | {:error, term()}
  def submit(number, branch, base, head, review_body, pr_body, opts \\ [])

  def submit(number, branch, base, head, review_body, pr_body, opts)
      when is_integer(number) and number > 0 and is_binary(branch) and is_binary(head) and
             is_binary(base) and is_binary(review_body) and is_binary(pr_body) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)

      with {:ok, pr} <- fetch(request_fun, token, owner, repo, number),
           :ok <- validate_target(pr, branch, base, head),
           {:ok, review} <- create(request_fun, token, owner, repo, number, head, review_body),
           :ok <- validate_review(review, head, review_body, pr["user"]["login"]),
           {:ok, updated_body} <- update_body(request_fun, token, owner, repo, number, pr_body, review["html_url"]),
           :ok <- verify_body(request_fun, token, owner, repo, number, updated_body) do
        {:ok, Map.put(review, "updated_body", updated_body)}
      end
    end
  end

  def submit(_number, _branch, _base, _head, _review_body, _pr_body, _opts), do: {:error, :invalid_review_request}

  defp update_body(request_fun, token, owner, repo, number, body, url) do
    updated = Regex.replace(~r/(?m)^Review: pending$/, body, "Review: #{url}")
    if updated == body, do: {:error, :review_url_placeholder_missing}, else: patch_body(request_fun, token, owner, repo, number, updated)
  end

  defp patch_body(request_fun, token, owner, repo, number, body) do
    request_fun.(%{
      method: :patch,
      url: "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls/#{number}",
      token: token,
      caller: "publication_attach_agent_review",
      body: %{"body" => body}
    })
    |> case do
      {:ok, %{status: 200, body: %{"body" => ^body}}} -> {:ok, body}
      {:ok, response} -> {:error, Access.github_status_error(response)}
      {:error, reason} -> {:error, Access.classify_error({:error, reason})}
    end
  end

  defp verify_body(request_fun, token, owner, repo, number, expected) do
    case fetch(request_fun, token, owner, repo, number) do
      {:ok, %{"body" => ^expected}} -> :ok
      {:ok, _pr} -> {:error, :pull_request_body_mismatch}
      error -> error
    end
  end

  defp fetch(request_fun, token, owner, repo, number) do
    request_fun.(%{
      method: :get,
      url: "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls/#{number}",
      token: token,
      caller: "publication_verify_review_pull_request"
    })
    |> case do
      {:ok, %{status: 200, body: pr}} when is_map(pr) -> {:ok, pr}
      {:ok, response} -> {:error, Access.github_status_error(response)}
      {:error, reason} -> {:error, Access.classify_error({:error, reason})}
    end
  end

  defp validate_target(pr, branch, base, head) do
    cond do
      pr["state"] != "open" -> {:error, :pull_request_not_open}
      get_in(pr, ["head", "ref"]) != branch -> {:error, :pull_request_branch_mismatch}
      get_in(pr, ["base", "ref"]) != base -> {:error, :pull_request_base_mismatch}
      get_in(pr, ["head", "sha"]) != head -> {:error, :pull_request_head_mismatch}
      true -> :ok
    end
  end

  defp create(request_fun, token, owner, repo, number, head, body) do
    request_fun.(%{
      method: :post,
      url: "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls/#{number}/reviews",
      token: token,
      caller: "publication_submit_agent_review",
      body: %{"body" => body, "event" => "COMMENT", "commit_id" => head}
    })
    |> case do
      {:ok, %{status: 200, body: review}} when is_map(review) -> {:ok, review}
      {:ok, response} -> {:error, Access.github_status_error(response)}
      {:error, reason} -> {:error, Access.classify_error({:error, reason})}
    end
  end

  defp validate_review(review, head, body, author) do
    if review["state"] == "COMMENTED" and review["commit_id"] == head and
         review["body"] == body and get_in(review, ["user", "login"]) == author and
         is_binary(review["html_url"]) do
      :ok
    else
      {:error, :agent_review_unconfirmed}
    end
  end
end
