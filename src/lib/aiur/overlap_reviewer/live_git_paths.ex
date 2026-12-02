defmodule Aiur.OverlapReviewer.LiveGitPaths do
  @moduledoc false

  alias Aiur.RepoBase.Clone
  alias Aiur.Workspace.WipPreservation.Command

  @local_env [{"GIT_NO_LAZY_FETCH", "1"}]

  @spec read([map()], Path.t(), String.t() | nil, String.t() | nil, keyword()) :: %{{String.t(), String.t()} => [binary()]}
  def read(rows, repo, remote, token, opts \\ [])

  def read([], _repo, _remote, _token, _opts), do: %{}

  def read(rows, repo, remote, token, opts) do
    run = Keyword.get(opts, :run, &Command.run/3)
    ranges = for %{base: base, head: head} <- rows, sha?(base) and sha?(head), do: {base, head}

    with :ok <- File.mkdir_p(repo),
         :ok <- ensure_bare(repo, run) do
      commits = ranges |> Enum.flat_map(fn {base, head} -> [base, head] end) |> Enum.uniq()
      {known, missing} = Enum.split_with(commits, &local_commit?(repo, &1, run))
      fetch_missing(repo, remote, token, known, missing, run)

      for range <- ranges,
          {:ok, paths} <- [changed_paths(repo, range, run)],
          into: %{},
          do: {range, paths}
    else
      _ -> %{}
    end
  end

  defp ensure_bare(repo, run) do
    if File.regular?(Path.join(repo, "HEAD")) do
      :ok
    else
      case git(repo, ["init", "--bare", "--quiet"], run) do
        {:ok, _output} -> :ok
        :error -> :error
      end
    end
  end

  defp local_commit?(repo, sha, run), do: match?({:ok, _}, git(repo, ["cat-file", "-e", "#{sha}^{commit}"], run))

  defp fetch_missing(_repo, _remote, _token, _known, [], _run), do: :ok

  defp fetch_missing(repo, remote, token, known, missing, run) when is_binary(remote) do
    negotiation_tips = Enum.map(known, &"--negotiation-tip=#{&1}")

    # A failed batch can still leave some ranges available locally.
    _result =
      git(
        repo,
        ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--filter=blob:none"] ++ negotiation_tips ++ ["--", remote | missing],
        run,
        Clone.git_auth_env(token),
        10_000
      )

    :ok
  end

  defp fetch_missing(_repo, _remote, _token, _known, _missing, _run), do: :ok

  defp changed_paths(repo, {base, head}, run) do
    with {:ok, output} <- git(repo, ["merge-base", base, head], run),
         merge_base = String.trim(output),
         true <- sha?(merge_base),
         {:ok, paths} <- git(repo, ["diff", "--name-only", "-z", "--no-renames", "--no-ext-diff", "--ignore-submodules=none", merge_base, head, "--"], run) do
      {:ok, :binary.split(paths, <<0>>, [:global, :trim_all])}
    else
      _ -> :error
    end
  end

  defp git(repo, args, run, env \\ [], timeout_ms \\ 2_000) do
    case run.("git", ["-C", repo | args], env: @local_env ++ env, timeout_ms: timeout_ms, stderr_to_stdout: hd(args) != "diff") do
      {:ok, {output, 0}} -> {:ok, output}
      _ -> :error
    end
  end

  defp sha?(value), do: is_binary(value) and Regex.match?(~r/\A[0-9a-f]{40}\z/, value)
end
