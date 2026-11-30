defmodule Aiur.GitHub.ContributionGitDiff do
  @moduledoc false

  alias Aiur.RepoBase
  alias Aiur.Workspace.WipPreservation.Command

  @type range :: {String.t(), String.t()}

  @doc "Compares exact path, mode and object ID changes between two pinned Git ranges."
  @spec identical?(String.t(), String.t(), range(), range()) :: boolean()
  def identical?(remote, token, {approved_base, approved}, {current_base, current}) do
    commits = Enum.uniq([approved_base, approved, current_base, current])

    if Enum.all?(commits, &Regex.match?(~r/\A[0-9a-f]{40}\z/, &1)) do
      suffix = :crypto.strong_rand_bytes(16) |> Base.url_encode64(padding: false)
      repo = Path.join(System.tmp_dir!(), "aiur-approval-carry-#{suffix}")

      case File.mkdir(repo) do
        :ok -> compare(repo, remote, RepoBase.git_auth_env(token), commits, {approved_base, approved}, {current_base, current})
        {:error, _} -> false
      end
    else
      false
    end
  end

  defp compare(repo, remote, env, commits, approved, current) do
    with {:ok, _} <- git(repo, ["init", "--bare", "--quiet"], env),
         {:ok, _} <- git(repo, ["fetch", "--no-tags", "--depth=1", "--filter=blob:none", "--", remote | commits], env),
         {:ok, delta} when delta != "" <- delta(repo, approved, env),
         {:ok, ^delta} <- delta(repo, current, env) do
      true
    else
      _ -> false
    end
  after
    File.rm_rf(repo)
  end

  defp delta(repo, {base, head}, env),
    do: git(repo, ["diff-tree", "-r", "--raw", "-z", "--no-renames", "--no-abbrev", "--no-ext-diff", "--ignore-submodules=none", base, head, "--"], env)

  defp git(repo, args, env) do
    case Command.run("git", ["-C", repo | args], env: env, timeout_ms: 30_000, stderr_to_stdout: hd(args) != "diff-tree") do
      {:ok, {output, 0}} -> {:ok, output}
      _ -> :error
    end
  end
end
