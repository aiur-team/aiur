defmodule Aiur.GitHub.PullRequests.Review do
  @moduledoc "Submits and verifies a current-head COMMENT review through the daemon credential."

  alias Aiur.GitHub.Access
  alias Aiur.GitHub.Config
  alias Aiur.GitHub.PullRequests.BodyUpdater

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
           :ok <- validate_target(pr, branch, base, head, "#{owner}/#{repo}"),
           {:ok, review} <- find_or_create(request_fun, token, owner, repo, number, head, review_body),
           :ok <- validate_review(review, head, review_body, get_in(pr, ["user", "login"]), Config.daemon_account()),
           {:ok, current_pr} <- fetch(request_fun, token, owner, repo, number),
           :ok <- validate_target(current_pr, branch, base, head, "#{owner}/#{repo}"),
           {:ok, updated_body} <- update_body(request_fun, token, owner, repo, number, pr_body, review["html_url"]),
           :ok <- verify_body(request_fun, token, owner, repo, number, %{branch: branch, base: base, head: head}, updated_body) do
        {:ok, Map.put(review, "updated_body", updated_body)}
      end
    end
  end

  def submit(_number, _branch, _base, _head, _review_body, _pr_body, _opts), do: {:error, :invalid_review_request}

  defp update_body(request_fun, token, _owner, _repo, number, body, url) do
    updated = Regex.replace(~r/(?m)^Review: pending$/, body, "Review: #{url}")
    if updated == body, do: {:error, :review_url_placeholder_missing}, else: patch_body(request_fun, token, number, updated)
  end

  defp patch_body(request_fun, token, number, body) do
    case BodyUpdater.update_body(number, body,
           token: token,
           request_fun: request_fun,
           caller: "publication_attach_agent_review"
         ) do
      {:ok, %{"body" => ^body}} -> {:ok, body}
      {:ok, response} -> {:error, Access.github_status_error(response)}
      {:error, _reason} = error -> error
    end
  end

  defp find_or_create(request_fun, token, owner, repo, number, head, body) do
    url = "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls/#{number}/reviews?per_page=100"

    case request_fun.(%{
           method: :get,
           url: url,
           token: token,
           caller: "publication_find_agent_review",
           freshness: :decision
         }) do
      {:ok, %{status: 200, body: reviews}} when is_list(reviews) ->
        case Enum.find(reviews, &matching_review?(&1, head, body)) do
          review when is_map(review) -> {:ok, review}
          nil -> create(request_fun, token, owner, repo, number, head, body)
        end

      {:ok, response} ->
        {:error, Access.github_status_error(response)}

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end

  defp matching_review?(review, head, body) do
    review["state"] == "COMMENTED" and review["commit_id"] == head and review["body"] == body and
      is_binary(review["html_url"])
  end

  defp verify_body(request_fun, token, owner, repo, number, target, expected) do
    case fetch(request_fun, token, owner, repo, number) do
      {:ok, pr} ->
        with :ok <- validate_target(pr, target.branch, target.base, target.head, "#{owner}/#{repo}"),
             true <- pr["body"] == expected do
          :ok
        else
          false -> {:error, :pull_request_body_mismatch}
          error -> error
        end

      error ->
        error
    end
  end

  defp fetch(request_fun, token, owner, repo, number) do
    request_fun.(%{
      method: :get,
      url: "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls/#{number}",
      token: token,
      caller: "publication_verify_review_pull_request",
      freshness: :decision
    })
    |> case do
      {:ok, %{status: 200, body: pr}} when is_map(pr) -> {:ok, pr}
      {:ok, response} -> {:error, Access.github_status_error(response)}
      {:error, reason} -> {:error, Access.classify_error({:error, reason})}
    end
  end

  defp validate_target(pr, branch, base, head, repository) do
    cond do
      pr["state"] != "open" -> {:error, :pull_request_not_open}
      get_in(pr, ["head", "repo", "full_name"]) != repository -> {:error, :pull_request_head_repository_mismatch}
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
      {:ok, %{status: status, body: review}} when status in [200, 201] and is_map(review) -> {:ok, review}
      {:ok, response} -> {:error, Access.github_status_error(response)}
      {:error, reason} -> {:error, Access.classify_error({:error, reason})}
    end
  end

  defp validate_review(review, head, body, pull_request_author, daemon_account) do
    actor = get_in(review, ["user", "login"])

    if review["state"] == "COMMENTED" and review["commit_id"] == head and
         review["body"] == body and actor in [pull_request_author, daemon_account] and
         is_binary(review["html_url"]) do
      :ok
    else
      {:error, :agent_review_unconfirmed}
    end
  end
end
