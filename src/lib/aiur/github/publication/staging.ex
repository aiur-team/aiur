defmodule Aiur.GitHub.Publication.Staging do
  @moduledoc false

  alias Aiur.GitHub.Publication.Sidecar
  alias Aiur.RepoBase

  @spec stage_and_push(Path.t(), Path.t() | nil, map(), String.t(), map(), map(), String.t(), keyword()) ::
          {:ok, String.t()} | {:error, term()}
  def stage_and_push(staging, workspace, request, branch, base, repo, token, opts) do
    sidecar_request = %{
      workspace: workspace,
      staging: staging,
      branch: branch,
      base_sha: base.sha,
      authorized_base_sha: base.authorized_sha,
      base_ref: base.ref,
      repo_url: repo.url,
      git_env: push_env(token),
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

  # Only the supplied PAT may authenticate the push: a rejected token must fail,
  # not fall through to a configured helper such as the operator's `gh` login.
  @doc false
  @spec push_env(String.t()) :: [{String.t(), String.t()}]
  def push_env(token) do
    RepoBase.git_auth_env(token) ++ [{"GIT_CONFIG_NOSYSTEM", "1"}, {"GIT_CONFIG_GLOBAL", "/dev/null"}]
  end

  defp run_sidecar(request, opts) do
    case Keyword.get(opts, :sidecar_runner) do
      runner when is_function(runner, 1) -> runner.(request)
      _ -> Sidecar.run(request)
    end
  end
end
