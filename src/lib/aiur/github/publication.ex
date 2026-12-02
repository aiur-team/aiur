defmodule Aiur.GitHub.Publication do
  @moduledoc "Imports a ticket's commit or patch into daemon-owned staging, pushes its ticket branch, and opens a draft PR."

  alias Aiur.{Config, OptimisticStart, RepoBase, TicketBranch}
  alias Aiur.GitHub.Access.Token
  alias Aiur.GitHub.PullRequests
  alias Aiur.Workspace.WipPreservation.Command

  @sha ~r/\A[0-9a-f]{40}\z/i
  @git_command_timeout_ms 120_000
  @template_path Path.expand("../../../../.github/pull_request_template.md", __DIR__)
  @external_resource @template_path
  @template File.read!(@template_path)

  @spec publish(map(), Path.t() | nil, String.t() | nil, map(), keyword()) :: {:ok, map()} | {:error, term()}
  def publish(issue, workspace, _worker_host, request, opts \\ []) do
    with {:ok, identifier} <- github_issue_number(issue),
         {:ok, repo} <- configured_repo(opts),
         {:ok, token} <- daemon_token(opts),
         {:ok, branch} <- ticket_branch(request, identifier),
         {:ok, base} <- authorized_base(issue, request, repo, opts),
         {:ok, staging} <- make_staging(repo, opts),
         {:ok, head_sha} <- stage_and_push(staging, workspace, request, branch, base, repo, token, opts),
         {:ok, body} <- finalize_body(close_issue(request["body"], identifier), head_sha, base),
         create_fun <- Keyword.get(opts, :create_fun, &PullRequests.Create.create/6),
         {:ok, pr} <- create_fun.(head_sha, branch, base.branch, request["title"], body, token: token, request_fun: Keyword.get(opts, :request_fun)) do
      {:ok, %{pull_request: pr["html_url"], number: pr["number"], head: head_sha, branch: branch, base: base.branch}}
    end
  end

  defp github_issue_number(%{identifier: identifier}) do
    if is_binary(identifier) and Regex.match?(~r/\A[0-9]+\z/, identifier), do: {:ok, identifier}, else: {:error, :github_issue_required}
  end

  defp github_issue_number(_issue), do: {:error, :github_issue_required}

  defp configured_repo(opts) do
    case Keyword.get(opts, :repo, Aiur.GitHub.Config.repo()) do
      repo when is_binary(repo) ->
        case String.split(repo, "/") do
          [owner, name] when owner != "" and name != "" -> {:ok, %{slug: repo, owner: owner, name: name, url: "https://github.com/#{repo}.git"}}
          _ -> {:error, :invalid_repository}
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

  defp ticket_branch(request, identifier) do
    branch = request["branch"]
    if is_binary(branch) and TicketBranch.ticket_branch?(branch, identifier), do: {:ok, branch}, else: {:error, :invalid_ticket_branch}
  end

  defp authorized_base(issue, request, repo, opts) do
    base_sha = request["base_sha"]

    cond do
      not (is_binary(base_sha) and Regex.match?(@sha, base_sha)) ->
        {:error, :invalid_base_sha}

      start = OptimisticStart.start_point(Map.get(issue, :optimistic_start)) ->
        branch = start.ref |> String.replace_prefix("refs/heads/", "")
        if String.downcase(start.sha) == String.downcase(base_sha), do: {:ok, %{branch: branch, sha: base_sha, ref: start.ref}}, else: {:error, :unauthorized_base}

      true ->
        branch = Keyword.get(opts, :base_branch, Config.base_branch())
        if is_binary(branch) and branch != "", do: {:ok, %{branch: branch, sha: base_sha, ref: "refs/heads/#{branch}", repo: repo}}, else: {:error, :base_branch_unavailable}
    end
  end

  defp make_staging(repo, opts) do
    root = Keyword.get(opts, :staging_root, Path.join(RepoBase.repo_path(repo.url), "publication-staging"))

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
    git_env = RepoBase.git_auth_env(token)
    bundle = Path.join(staging, "worker.bundle")
    patch = Path.join(staging, "worker.patch")

    result =
      with {:ok, _out} <- command(staging, ["init"], opts),
           {:ok, _out} <- command(staging, ["config", "core.hooksPath", "/dev/null"], opts),
           {:ok, _out} <- command(staging, ["remote", "add", "origin", repo.url], opts),
           {:ok, _out} <- command(staging, ["fetch", "--no-tags", "origin", base.ref], opts, git_env),
           :ok <- verify_base_object(staging, base.sha, opts),
           {:ok, _out} <- command(staging, ["checkout", "-b", branch, base.sha], opts),
           {:ok, head_sha} <- import_source(staging, workspace, request, bundle, patch, branch, opts),
           :ok <- descendant?(staging, base.sha, head_sha, opts),
           {:ok, _out} <- command(staging, ["push", "--no-verify", "origin", "#{head_sha}:refs/heads/#{branch}"], opts, git_env) do
        {:ok, head_sha}
      else
        {:error, reason} -> {:error, reason}
      end

    case File.rm_rf(staging) do
      {:ok, _removed} ->
        result

      {:error, reason, path} ->
        require Logger
        Logger.error("github_publication staging_cleanup_failed path=#{inspect(path)} reason=#{inspect(reason)}")
        result
    end
  end

  defp import_source(staging, workspace, %{"commit_sha" => sha}, bundle, _patch, branch, opts)
       when is_binary(sha) and is_binary(workspace) do
    with {:ok, current_branch} <- command(workspace, ["branch", "--show-current"], opts),
         :ok <- if(String.trim(current_branch) == branch, do: :ok, else: {:error, :workspace_branch_mismatch}),
         {:ok, head_sha} <- command(workspace, ["rev-parse", "HEAD"], opts),
         :ok <- if(String.trim(head_sha) == sha, do: :ok, else: {:error, :workspace_commit_mismatch}),
         {:ok, _out} <- command(workspace, ["bundle", "create", bundle, sha], opts),
         {:ok, _out} <- command(staging, ["fetch", "--no-tags", bundle, sha], opts),
         {:ok, _out} <- command(staging, ["update-ref", "refs/heads/publication", sha], opts),
         {:ok, head} <- command(staging, ["rev-parse", "refs/heads/publication^{commit}"], opts) do
      sha_result({:ok, head})
    else
      {:error, reason} -> {:error, reason}
    end
  end

  defp import_source(staging, _workspace, %{"format_patch" => contents}, _bundle, patch, _branch, opts)
       when is_binary(contents) do
    with :ok <- File.write(patch, contents, [:binary]),
         {:ok, _out} <- command(staging, ["am", "--3way", patch], opts),
         {:ok, head} <- command(staging, ["rev-parse", "HEAD"], opts) do
      sha_result({:ok, head})
    end
  end

  defp import_source(_staging, _workspace, _request, _bundle, _patch, _branch, _opts), do: {:error, :source_unavailable}

  defp verify_base_object(staging, sha, opts) do
    case command(staging, ["merge-base", "--is-ancestor", sha, "FETCH_HEAD"], opts) do
      {:ok, _} -> :ok
      {:error, _} -> {:error, :base_commit_unavailable}
    end
  end

  defp descendant?(staging, base, head, opts) do
    case command(staging, ["merge-base", "--is-ancestor", base, head], opts) do
      {:ok, _} -> :ok
      {:error, _} -> {:error, :commit_not_based_on_authorized_base}
    end
  end

  defp command(path, args, opts, env \\ []) do
    git_args = ["-C", path | args]

    case Keyword.get(opts, :git_command) do
      run when is_function(run, 3) ->
        case run.("git", git_args, stderr_to_stdout: true, env: env) do
          {out, 0} -> {:ok, out}
          {_out, _status} -> {:error, :publication_git_failed}
        end

      _default ->
        case Command.run("git", git_args, timeout_ms: @git_command_timeout_ms, stderr_to_stdout: true, env: env) do
          {:ok, {out, 0}} -> {:ok, out}
          {:ok, {_out, _status}} -> {:error, :publication_git_failed}
          {:error, {:command_timeout, _command, _args, _timeout}} -> {:error, :publication_git_timeout}
          {:error, _reason} -> {:error, :publication_git_failed}
        end
    end
  rescue
    _ -> {:error, :publication_git_failed}
  end

  defp sha_result({:ok, output}) do
    sha = String.trim(output)
    if Regex.match?(@sha, sha), do: {:ok, sha}, else: {:error, :publication_commit_unavailable}
  end

  defp sha_result(_), do: {:error, :publication_commit_unavailable}

  defp close_issue(body, identifier) do
    if String.contains?(body, "Closes ##{identifier}"), do: body, else: "Closes ##{identifier}\n\n" <> body
  end

  defp finalize_body(body, head_sha, base) do
    with {:ok, policy} <- local_test_policy() do
      body = body |> set_evidence_line("Tested head", head_sha) |> set_evidence_line("Base", "#{base.branch} @ #{base.sha}")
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
