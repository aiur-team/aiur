defmodule Aiur.GitHub.Publication.Identity do
  @moduledoc false

  alias Aiur.{Config, OptimisticStart, TicketBranch}
  alias Aiur.GitHub.Access.WrapperToken
  alias Aiur.Ownership.Fence

  @sha ~r/\A[0-9a-f]{40}\z/i

  @spec github_issue_number(map()) :: {:ok, String.t()} | {:error, atom()}
  def github_issue_number(%{identifier: identifier}) do
    if is_binary(identifier) and Regex.match?(~r/\A[0-9]+\z/, identifier),
      do: {:ok, identifier},
      else: {:error, :github_issue_required}
  end

  def github_issue_number(_issue), do: {:error, :github_issue_required}

  @spec configured_repo(keyword()) :: {:ok, map()} | {:error, atom()}
  def configured_repo(opts) do
    case Keyword.get(opts, :repo, Aiur.GitHub.Config.repo()) do
      repo when is_binary(repo) ->
        case String.split(repo, "/") do
          [owner, name] when owner != "" and name != "" ->
            {:ok, %{slug: repo, owner: owner, name: name, url: "https://github.com/#{repo}.git"}}

          _ ->
            {:error, :invalid_repository}
        end

      _ ->
        {:error, :repository_unavailable}
    end
  end

  # The daemon-held machine-user PAT (`GITHUB_TOKEN`), never the App
  # installation token: the App is a ruleset bypass actor and publication must
  # not write as one. No PAT means publication refuses rather than falling back.
  @spec daemon_token(keyword()) :: {:ok, String.t()} | {:error, atom()}
  def daemon_token(opts) do
    case Keyword.get_lazy(opts, :daemon_token, &WrapperToken.resolve_credential/0) do
      token when is_binary(token) and token != "" -> {:ok, token}
      _ -> {:error, :daemon_credential_unavailable}
    end
  end

  @spec ownership_fence(String.t(), keyword()) :: :ok | {:error, term()}
  def ownership_fence(identifier, opts) do
    if Keyword.get_lazy(opts, :ownership_enabled?, &Aiur.Ownership.enabled?/0) do
      case Keyword.get(opts, :ownership_fence, &Fence.check/1).(identifier) do
        {:ok, _claim} -> :ok
        {:moved, _claim} -> {:error, :ownership_moved}
        {:unknown, reason} -> {:error, {:ownership_unknown, reason}}
      end
    else
      :ok
    end
  end

  @spec ticket_branch(map(), String.t()) :: {:ok, String.t()} | {:error, atom()}
  def ticket_branch(request, identifier) do
    branch = request["branch"]

    if is_binary(branch) and TicketBranch.ticket_branch?(branch, identifier),
      do: {:ok, branch},
      else: {:error, :invalid_ticket_branch}
  end

  @spec authorized_base(map(), map(), map(), keyword()) :: {:ok, map()} | {:error, atom()}
  def authorized_base(issue, request, repo, opts) do
    base_sha = request["base_sha"]

    cond do
      not (is_binary(base_sha) and Regex.match?(@sha, base_sha)) ->
        {:error, :invalid_base_sha}

      start = OptimisticStart.start_point(Map.get(issue, :optimistic_start)) ->
        branch = start.ref |> String.replace_prefix("refs/heads/", "")
        {:ok, %{branch: branch, sha: base_sha, ref: start.ref, authorized_sha: start.sha}}

      true ->
        branch = Keyword.get(opts, :base_branch, Config.base_branch())

        if is_binary(branch) and branch != "",
          do: {:ok, %{branch: branch, sha: base_sha, ref: "refs/heads/#{branch}", repo: repo, authorized_sha: base_sha}},
          else: {:error, :base_branch_unavailable}
    end
  end
end
