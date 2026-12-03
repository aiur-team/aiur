defmodule Aiur.GitHub.Publication do
  @moduledoc "Imports a ticket's commit or patch into daemon-owned staging, pushes its ticket branch, opens a draft PR, and marks that PR ready through the daemon."

  alias Aiur.{Config, OptimisticStart, RepoBase, TicketBranch}
  alias Aiur.GitHub.Access.Token
  alias Aiur.GitHub.Publication.Comment
  alias Aiur.GitHub.Publication.Sidecar
  alias Aiur.GitHub.PullRequests
  alias Aiur.Ownership.Fence

  @sha ~r/\A[0-9a-f]{40}\z/i
  @template_path Path.expand("../../../../.github/pull_request_template.md", __DIR__)
  @external_resource @template_path
  @template File.read!(@template_path)

  @spec publish(map(), Path.t() | nil, String.t() | nil, map(), keyword()) ::
          {:ok, map()} | {:error, term()}
  def publish(issue, workspace, _worker_host, request, opts \\ []) do
    with {:ok, identifier} <- github_issue_number(issue),
         :ok <- ownership_fence(identifier, opts),
         {:ok, repo} <- configured_repo(opts),
         {:ok, token} <- daemon_token(opts),
         {:ok, branch} <- ticket_branch(request, identifier),
         {:ok, base} <- authorized_base(issue, request, repo, opts),
         :ok <- validate_body_before_push(close_issue(request["body"], identifier), base),
         {:ok, staging} <- make_staging(repo, opts),
         {:ok, head_sha} <-
           stage_and_push(staging, workspace, request, branch, base, repo, token, opts),
         {:ok, body} <- finalize_body(close_issue(request["body"], identifier), head_sha, base),
         create_fun <- Keyword.get(opts, :create_fun, &PullRequests.Create.create/6),
         {:ok, pr} <-
           create_fun.(head_sha, branch, base.branch, request["title"], body,
             token: token,
             request_fun: Keyword.get(opts, :request_fun)
           ) do
      {:ok,
       %{
         pull_request: pr["html_url"],
         number: pr["number"],
         head_sha: head_sha,
         branch: branch,
         base: base.branch
       }}
    end
  end

  @spec mark_ready(map(), Path.t() | nil, String.t() | nil, map(), keyword()) ::
          {:ok, map()} | {:error, term()}
  def mark_ready(issue, _workspace, _worker_host, request, opts \\ []) do
    with {:ok, identifier} <- github_issue_number(issue),
         :ok <- ownership_fence(identifier, opts),
         {:ok, repo} <- configured_repo(opts),
         {:ok, token} <- daemon_token(opts),
         {:ok, branch} <- ticket_branch(request, identifier),
         {:ok, base} <- authorized_base(issue, request, repo, opts),
         head when is_binary(head) <- request["head_sha"],
         true <- Regex.match?(@sha, head),
         number when is_integer(number) and number > 0 <- request["pull_request_number"],
         {:ok, body} <- ready_body(request["body"], head, repo.slug),
         ready_fun <- Keyword.get(opts, :ready_fun, &PullRequests.Ready.mark_ready/7),
         {:ok, pr} <-
           ready_fun.(number, branch, base.branch, base.sha, head, body,
             token: token,
             request_fun: Keyword.get(opts, :request_fun)
           ) do
      {:ok,
       %{
         pull_request: pr["html_url"],
         number: pr["number"],
         head: head,
         branch: branch,
         base: base.branch,
         ready: true
       }}
    else
      {:error, reason} -> {:error, reason}
      false -> {:error, :invalid_head_sha}
      _missing -> {:error, :invalid_ready_request}
    end
  end

  @spec submit_review(map(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def submit_review(issue, request, opts \\ []) do
    with {:ok, identifier} <- github_issue_number(issue),
         :ok <- ownership_fence(identifier, opts),
         {:ok, repo} <- configured_repo(opts),
         {:ok, token} <- daemon_token(opts),
         {:ok, branch} <- ticket_branch(request, identifier),
         {:ok, base} <- authorized_base(issue, request, repo, opts),
         head when is_binary(head) <- request["head_sha"],
         true <- Regex.match?(@sha, head),
         number when is_integer(number) and number > 0 <- request["pull_request_number"],
         body when is_binary(body) <- request["review_body"],
         true <- String.starts_with?(body, "Agent review at #{head}") or String.starts_with?(body, "Aiur self-review at #{head}:"),
         pr_body when is_binary(pr_body) <- request["body"],
         :ok <- validate_review_body(repo.slug, pr_body, head, request["base_sha"]),
         review_fun <- Keyword.get(opts, :review_fun, &PullRequests.Review.submit/7),
         {:ok, review} <- review_fun.(number, branch, base.branch, head, body, pr_body, token: token) do
      {:ok, %{pull_request_number: number, head_sha: head, review: review["html_url"], repo: repo.slug}}
    else
      {:error, reason} -> {:error, reason}
      false -> {:error, :invalid_agent_review}
      _missing -> {:error, :invalid_agent_review_request}
    end
  end

  @spec write_comment(map(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def write_comment(issue, request, opts \\ []) do
    with {:ok, identifier} <- github_issue_number(issue),
         :ok <- ownership_fence(identifier, opts),
         body when is_binary(body) <- request["body"],
         {:ok, comment} <-
           Comment.write(identifier, body, request["comment_id"],
             token: Keyword.get_lazy(opts, :daemon_token, &Token.token/0),
             request_fun: Keyword.get(opts, :request_fun)
           ) do
      {:ok, comment}
    else
      {:error, reason} -> {:error, reason}
      _missing -> {:error, :invalid_issue_comment}
    end
  end

  defp validate_review_body(repo, body, head, base_sha) do
    with true <- Aiur.ReviewPolicy.reviewed_head(body) == head,
         true <- Regex.match?(@sha, base_sha || ""),
         true <- Regex.match?(~r/(?m)^Review: pending$/, body),
         {:ok, policy} <- local_test_policy(),
         [] <- Aiur.PrBodyLint.errors(@template, body, policy: policy, head: head),
         :ok <- Aiur.PrePrEvidence.verify_ready(repo, body, head) do
      :ok
    else
      false -> {:error, :invalid_agent_review_body}
      {:error, reason} -> {:error, reason}
      errors when is_list(errors) -> {:error, {:invalid_pull_request_body, errors}}
    end
  end

  defp ready_body(body, head, repo) when is_binary(body) do
    with true <- byte_size(body) in 1..1_000_000,
         {:ok, policy} <- local_test_policy(),
         [] <- Aiur.PrBodyLint.errors(@template, body, policy: policy, head: head),
         :ok <- Aiur.PrePrEvidence.verify_ready(repo, body, head) do
      {:ok, body}
    else
      false -> {:error, :invalid_pull_request_body}
      {:error, reason} -> {:error, reason}
      errors when is_list(errors) -> {:error, {:invalid_pull_request_body, errors}}
    end
  end

  defp ready_body(_body, _head, _repo), do: {:error, :invalid_pull_request_body}

  defp github_issue_number(%{identifier: identifier}) do
    if is_binary(identifier) and Regex.match?(~r/\A[0-9]+\z/, identifier),
      do: {:ok, identifier},
      else: {:error, :github_issue_required}
  end

  defp github_issue_number(_issue), do: {:error, :github_issue_required}

  defp configured_repo(opts) do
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

  defp daemon_token(opts) do
    case Keyword.get_lazy(opts, :daemon_token, &Token.token/0) do
      token when is_binary(token) and token != "" -> {:ok, token}
      _ -> {:error, :daemon_credential_unavailable}
    end
  end

  defp ownership_fence(identifier, opts) do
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

  defp validate_body_before_push(body, base) when is_binary(body) and byte_size(body) in 1..1_000_000 do
    with {:ok, policy} <- local_test_policy(),
         body <-
           body
           |> set_evidence_line("Tested head", String.duplicate("0", 40))
           |> set_evidence_line("Base", "#{base.branch} @ #{base.sha}"),
         [] <- Aiur.PrBodyLint.errors(@template, body, policy: policy) do
      :ok
    else
      {:error, reason} -> {:error, reason}
      errors when is_list(errors) -> {:error, {:invalid_pull_request_body, errors}}
    end
  end

  defp validate_body_before_push(_body, _base), do: {:error, :invalid_pull_request_body}

  defp ticket_branch(request, identifier) do
    branch = request["branch"]

    if is_binary(branch) and TicketBranch.ticket_branch?(branch, identifier),
      do: {:ok, branch},
      else: {:error, :invalid_ticket_branch}
  end

  defp authorized_base(issue, request, repo, opts) do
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

  defp make_staging(repo, opts) do
    root =
      Keyword.get(
        opts,
        :staging_root,
        Path.join(RepoBase.repo_path(repo.url), "publication-staging")
      )

    with :ok <- File.mkdir_p(root),
         {:ok, %File.Stat{type: :directory}} <- File.lstat(root),
         :ok <- File.chmod(root, 0o700) do
      path = Path.join(root, "publish-#{System.unique_integer([:positive])}")
      File.mkdir_p!(path)
      File.chmod!(path, 0o700)
      {:ok, path}
    else
      _ -> {:error, :private_staging_unavailable}
    end
  rescue
    _ -> {:error, :private_staging_unavailable}
  end

  defp stage_and_push(staging, workspace, request, branch, base, repo, token, opts) do
    sidecar_request = %{
      workspace: workspace,
      staging: staging,
      branch: branch,
      base_sha: base.sha,
      authorized_base_sha: base.authorized_sha,
      base_ref: base.ref,
      repo_url: repo.url,
      git_env: RepoBase.git_auth_env(token),
      commit_sha: request["commit_sha"],
      format_patch: request["format_patch"]
    }

    result = run_sidecar(sidecar_request, opts)

    case File.rm_rf(staging) do
      {:ok, _removed} ->
        result

      {:error, reason, path} ->
        require Logger

        Logger.error("github_publication staging_cleanup_failed path=#{inspect(path)} reason=#{inspect(reason)}")

        result
    end
  end

  defp run_sidecar(request, opts) do
    case Keyword.get(opts, :sidecar_runner) do
      runner when is_function(runner, 1) -> runner.(request)
      _ -> Sidecar.run(request)
    end
  end

  defp close_issue(body, identifier) do
    if String.contains?(body, "Closes ##{identifier}"),
      do: body,
      else: "Closes ##{identifier}\n\n" <> body
  end

  defp finalize_body(body, head_sha, base) do
    with {:ok, policy} <- local_test_policy() do
      body =
        body
        |> set_evidence_line("Tested head", head_sha)
        |> set_evidence_line("Base", "#{base.branch} @ #{base.sha}")

      errors = Aiur.PrBodyLint.errors(@template, body, policy: policy, head: head_sha)

      case errors do
        [] -> {:ok, body}
        errors -> {:error, {:invalid_pull_request_body, errors}}
      end
    end
  end

  defp set_evidence_line(body, label, value) do
    pattern = Regex.compile!("(?m)^#{Regex.escape(label)}:.*$")

    if Regex.match?(pattern, body) do
      Regex.replace(pattern, body, "#{label}: #{value}", global: false)
    else
      Regex.replace(~r/(?m)^## Local tests\s*\n/, body, "## Local tests\n\n#{label}: #{value}\n", global: false)
    end
  end

  defp local_test_policy do
    case Aiur.MergePolicy.current() do
      %{local_tests: policy} when is_atom(policy) or is_binary(policy) -> {:ok, to_string(policy)}
      _ -> {:error, :merge_policy_unavailable}
    end
  rescue
    _error -> {:error, :merge_policy_unavailable}
  end
end
