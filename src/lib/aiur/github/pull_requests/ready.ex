defmodule Aiur.GitHub.PullRequests.Ready do
  @moduledoc "Marks a validated, daemon-published draft pull request ready for review."

  alias Aiur.GitHub.Access
  alias Aiur.GitHub.PullRequests.BodyUpdater

  @spec mark_ready(
          pos_integer(),
          String.t(),
          String.t(),
          String.t(),
          String.t(),
          String.t(),
          keyword()
        ) ::
          {:ok, map()} | {:error, term()}
  def mark_ready(number, branch, base, base_sha, head_sha, body, opts \\ [])

  def mark_ready(number, branch, base, base_sha, head_sha, body, opts)
      when is_integer(number) and number > 0 and is_binary(branch) and is_binary(base) and
             is_binary(base_sha) and is_binary(head_sha) and is_binary(body) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request_fun = Keyword.get(opts, :request_fun) || (&Access.default_request_fun/1)

      with {:ok, pr} <- fetch(request_fun, token, owner, repo, number),
           :ok <- validate_target(pr, branch, base, base_sha, head_sha, "#{owner}/#{repo}"),
           :ok <- validate_base_ancestry(request_fun, token, owner, repo, base_sha, get_in(pr, ["base", "sha"])),
           {:ok, _updated} <- update_body(request_fun, token, owner, repo, number, pr, body),
           {:ok, verified_body} <- fetch(request_fun, token, owner, repo, number),
           :ok <- validate_body_update(verified_body, branch, base, base_sha, head_sha, body, "#{owner}/#{repo}"),
           :ok <- validate_base_ancestry(request_fun, token, owner, repo, base_sha, get_in(verified_body, ["base", "sha"])),
           {:ok, ready} <- transition(request_fun, token, verified_body, opts),
           {:ok, verified} <- fetch(request_fun, token, owner, repo, number),
           :ok <- validate_ready(verified, branch, base, base_sha, head_sha, body, "#{owner}/#{repo}"),
           :ok <- validate_base_ancestry(request_fun, token, owner, repo, base_sha, get_in(verified, ["base", "sha"])) do
        {:ok, Map.merge(ready, Map.take(verified, ["html_url", "number"]))}
      end
    end
  end

  def mark_ready(_number, _branch, _base, _base_sha, _head_sha, _body, _opts),
    do: {:error, :invalid_ready_request}

  defp fetch(request_fun, token, owner, repo, number) do
    url = "#{Access.base_url()}/repos/#{owner}/#{repo}/pulls/#{number}"

    case request_fun.(%{
           method: :get,
           url: url,
           token: token,
           caller: "publication_verify_ready_pull_request",
           freshness: :decision
         }) do
      {:ok, %{status: 200, body: pr}} when is_map(pr) -> {:ok, pr}
      {:ok, response} -> {:error, Access.github_status_error(response)}
      {:error, reason} -> {:error, Access.classify_error({:error, reason})}
    end
  end

  defp validate_base_ancestry(request_fun, token, owner, repo, tested_base, current_base)
       when is_binary(tested_base) and is_binary(current_base) do
    if String.downcase(tested_base) == String.downcase(current_base) do
      :ok
    else
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/compare/#{tested_base}...#{current_base}"

      case request_fun.(%{
             method: :get,
             url: url,
             token: token,
             caller: "publication_verify_base_ancestry",
             freshness: :decision
           }) do
        {:ok, %{status: 200, body: %{"status" => status}}} when status in ["ahead", "identical"] -> :ok
        {:ok, %{status: 200, body: _comparison}} -> {:error, :pull_request_base_changed}
        {:ok, response} -> {:error, Access.github_status_error(response)}
        {:error, reason} -> {:error, Access.classify_error({:error, reason})}
      end
    end
  end

  defp validate_base_ancestry(_request_fun, _token, _owner, _repo, _tested_base, _current_base),
    do: {:error, :pull_request_base_changed}

  defp update_body(request_fun, token, _owner, _repo, number, %{"body" => body} = pr, body) do
    if body == Map.get(pr, "body"),
      do: {:ok, pr},
      else: patch_body(request_fun, token, number, body)
  end

  defp update_body(request_fun, token, _owner, _repo, number, _pr, body),
    do: patch_body(request_fun, token, number, body)

  defp patch_body(request_fun, token, number, body) do
    case BodyUpdater.update_body(number, body,
           token: token,
           request_fun: request_fun,
           caller: "publication_update_ready_pull_request"
         ) do
      {:ok, pr} -> {:ok, pr}
      {:error, _reason} = error -> error
    end
  end

  defp validate_body_update(pr, branch, base, base_sha, head_sha, body, repository) do
    with :ok <- validate_target(pr, branch, base, base_sha, head_sha, repository),
         true <- Map.get(pr, "body") == body do
      :ok
    else
      false -> {:error, :pull_request_body_mismatch}
      error -> error
    end
  end

  defp validate_target(pr, branch, base, _base_sha, head_sha, repository) do
    cond do
      Map.get(pr, "state") != "open" -> {:error, :pull_request_not_open}
      get_in(pr, ["head", "repo", "full_name"]) != repository -> {:error, :pull_request_head_repository_mismatch}
      get_in(pr, ["head", "ref"]) != branch -> {:error, :pull_request_branch_mismatch}
      get_in(pr, ["head", "sha"]) != head_sha -> {:error, :pull_request_head_mismatch}
      get_in(pr, ["base", "ref"]) != base -> {:error, :pull_request_base_mismatch}
      Map.get(pr, "draft") not in [true, false] -> {:error, :invalid_pull_request_response}
      true -> :ok
    end
  end

  defp transition(_request_fun, _token, %{"draft" => false} = pr, _opts),
    do: {:ok, pr}

  defp transition(request_fun, token, %{"node_id" => id}, opts) when is_binary(id) and id != "" do
    mutation = "mutation AiurMarkPullRequestReady($id: ID!) { markPullRequestReadyForReview(input: {pullRequestId: $id}) { pullRequest { id number url isDraft } } }"

    graphql = Keyword.get(opts, :graphql_fun, &Access.github_graphql/5)

    case graphql.(request_fun, token, mutation, %{"id" => id}, caller: "publication_mark_pr_ready") do
      {:ok, %{"data" => %{"markPullRequestReadyForReview" => %{"pullRequest" => %{"isDraft" => false} = pr}}}} ->
        {:ok, %{"number" => pr["number"], "html_url" => pr["url"], "draft" => false}}

      {:ok, _response} ->
        {:error, :pull_request_still_draft}

      {:error, _reason} = error ->
        error
    end
  end

  defp transition(_request_fun, _token, _pr, _opts), do: {:error, :pull_request_node_id_missing}

  defp validate_ready(pr, branch, base, base_sha, head_sha, body, repository) do
    case validate_target(pr, branch, base, base_sha, head_sha, repository) do
      :ok ->
        cond do
          Map.get(pr, "draft") != false -> {:error, :pull_request_still_draft}
          Map.get(pr, "body") != body -> {:error, :pull_request_body_mismatch}
          true -> :ok
        end

      error ->
        error
    end
  end
end
