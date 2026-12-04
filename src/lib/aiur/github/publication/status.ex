defmodule Aiur.GitHub.Publication.Status do
  @moduledoc "Authenticated, ticket-scoped pull request facts for workers."

  alias Aiur.GitHub.{Access, Client, Config}
  alias Aiur.GitHub.Access.WrapperToken
  alias Aiur.TicketBranch

  @spec read(map(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def read(issue, request, opts \\ []) do
    with {:ok, identifier} <- github_issue_number(issue),
         {:ok, repo} <- configured_repo(opts),
         {:ok, branch} <- ticket_branch(request, identifier),
         number when is_integer(number) and number > 0 <- request["pull_request_number"],
         {:ok, token} <- daemon_token(opts),
         status_opts <- Keyword.put(opts, :token, token),
         {:ok, status} <- Client.publication_status(number, status_opts),
         head <- status.head_sha,
         {:ok, pull_request} <- current_pull_request(number, repo, status_opts),
         :ok <- validate_target(pull_request, branch, repo.slug, head) do
      {:ok,
       %{
         number: number,
         branch: branch,
         head_sha: head,
         base: get_in(pull_request, ["base", "ref"]),
         state: pull_request["state"],
         draft: pull_request["draft"],
         mergeable: status.mergeable,
         review_decision: status.review_decision,
         pull_request: pull_request["html_url"]
       }}
    else
      {:error, _reason} = error -> error
      false -> {:error, :invalid_pull_request_status}
      _missing -> {:error, :invalid_pull_request_status_request}
    end
  end

  defp current_pull_request(number, repo, opts) do
    request_fun = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
    url = "#{Access.base_url()}/repos/#{repo.owner}/#{repo.name}/pulls/#{number}"

    case request_fun.(%{
           method: :get,
           url: url,
           token: Keyword.fetch!(opts, :token),
           caller: "publication_agent_pr_status",
           freshness: :decision
         }) do
      {:ok, %{status: 200, body: pr}} when is_map(pr) -> {:ok, pr}
      {:ok, response} -> {:error, Access.github_status_error(response)}
      {:error, reason} -> {:error, Access.classify_error({:error, reason})}
    end
  end

  defp validate_target(pr, branch, repository, head) do
    cond do
      pr["state"] != "open" -> {:error, :pull_request_not_open}
      get_in(pr, ["head", "ref"]) != branch -> {:error, :pull_request_branch_mismatch}
      get_in(pr, ["head", "sha"]) != head -> {:error, :pull_request_head_mismatch}
      get_in(pr, ["head", "repo", "full_name"]) != repository -> {:error, :pull_request_head_repository_mismatch}
      is_binary(get_in(pr, ["base", "ref"])) -> :ok
      true -> {:error, :invalid_pull_request_response}
    end
  end

  defp github_issue_number(%{identifier: identifier}) do
    if is_binary(identifier) and Regex.match?(~r/\A[0-9]+\z/, identifier),
      do: {:ok, identifier},
      else: {:error, :github_issue_required}
  end

  defp github_issue_number(_issue), do: {:error, :github_issue_required}

  defp configured_repo(opts) do
    case Keyword.get(opts, :repo, Config.repo()) do
      repo when is_binary(repo) ->
        case String.split(repo, "/") do
          [owner, name] when owner != "" and name != "" ->
            {:ok, %{slug: repo, owner: owner, name: name}}

          _ ->
            {:error, :invalid_repository}
        end

      _ ->
        {:error, :repository_unavailable}
    end
  end

  defp ticket_branch(request, identifier) do
    branch = request["branch"]

    if is_binary(branch) and TicketBranch.ticket_branch?(branch, identifier),
      do: {:ok, branch},
      else: {:error, :invalid_ticket_branch}
  end

  defp daemon_token(opts) do
    case Keyword.get_lazy(opts, :daemon_token, &WrapperToken.resolve_credential/0) do
      token when is_binary(token) and token != "" -> {:ok, token}
      _ -> {:error, :daemon_credential_unavailable}
    end
  end
end
