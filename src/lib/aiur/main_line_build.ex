defmodule Aiur.MainLineBuild do
  @moduledoc "Reports whether the running release commit is contained in its tracked integration branch."

  require Logger
  alias Aiur.BuildStamp
  alias Aiur.Protocol.ObservationAge
  alias Aiur.Signal
  @alert "system.build.not_on_main"

  @type result :: %{
          status: :on_main | :not_on_main | :unknown,
          commit: String.t() | nil,
          branch: String.t() | nil,
          commits_ahead: non_neg_integer() | nil,
          commits_behind: non_neg_integer() | nil,
          built_at: DateTime.t() | nil,
          age_seconds: non_neg_integer() | nil,
          tip_pr: pos_integer() | nil
        }

  @spec current(keyword()) :: result()
  def current(opts \\ []) do
    stamp =
      Keyword.get_lazy(opts, :stamp, fn ->
        if path = opts[:stamp_path], do: BuildStamp.read(path), else: BuildStamp.running()
      end)

    branch = Keyword.get_lazy(opts, :base_branch, &Aiur.Config.base_branch/0)
    git = Keyword.get(opts, :git, &System.cmd/3)
    now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)
    result = unknown(valid_sha(stamp["source_sha"]), branch, stamp["built_at"], now)
    compare(result, stamp["repo_root"], git)
  rescue
    _error -> unknown(nil, nil, nil, DateTime.utc_now())
  end

  @spec line(result()) :: String.t()
  def line(%{status: :on_main, commit: sha, branch: branch}), do: "build: #{sha} (on #{branch})"
  def line(%{status: :not_on_main, commit: sha, commits_ahead: count, branch: branch}), do: "build: #{sha} NOT ON #{String.upcase(branch)} (#{count} commits ahead)"
  def line(%{status: :unknown, commit: sha}), do: "build: #{sha || "unknown"} (unknown)"

  @spec status_line(result()) :: String.t()
  def status_line(result) do
    age = if is_integer(result.age_seconds), do: "built #{ObservationAge.short_label(result.age_seconds)} ago", else: "build age unknown"
    behind = result.commits_behind || "unknown"
    pr = if result.tip_pr, do: " (##{result.tip_pr})", else: ""
    "#{line(result)} · #{age} · #{behind} commits behind origin/#{result.branch || "unknown"}#{pr}"
  end

  @doc "Logs and raises an attention when this release is outside the tracked integration branch."
  @spec announce(keyword()) :: :ok
  def announce(opts \\ []) do
    case Keyword.get_lazy(opts, :current, &current/0).() do
      %{status: :not_on_main, commit: sha, commits_ahead: count, branch: branch} ->
        message = "Running build #{sha} is not on #{branch} (#{count} commits ahead)."
        Keyword.get(opts, :warn, &Logger.warning/1).(message)
        _ = Keyword.get(opts, :alert, &Signal.alert/2).(@alert, message: message, reason: message, needs_attention: true, severity: "warning")
        :ok

      _other ->
        :ok
    end
  rescue
    _error -> :ok
  end

  defp unknown(sha, branch, built_at, now) do
    built_at = parse_time(built_at)
    age = if built_at && DateTime.compare(now, built_at) != :lt, do: DateTime.diff(now, built_at)
    %{status: :unknown, commit: sha, branch: branch, commits_ahead: nil, commits_behind: nil, built_at: built_at, age_seconds: age, tip_pr: nil}
  end

  defp parse_time(value) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, datetime, _offset} -> datetime
      _error -> nil
    end
  end

  defp parse_time(_value), do: nil

  defp compare(%{commit: sha, branch: branch} = result, root, git) when is_binary(sha) and is_binary(branch) and is_binary(root) do
    base_ref = "refs/remotes/origin/" <> branch

    with {tip, 0} <- git.("git", ["-C", root, "rev-parse", "--verify", base_ref <> "^{commit}"], stderr_to_stdout: true),
         tip when is_binary(tip) <- valid_sha(String.trim(tip)),
         {counts, 0} <- git.("git", ["-C", root, "rev-list", "--left-right", "--count", sha <> "..." <> tip], stderr_to_stdout: true),
         [ahead, behind] <- counts |> String.split() |> Enum.map(&Integer.parse/1),
         {ahead, ""} <- ahead,
         {behind, ""} <- behind do
      status = if ahead == 0, do: :on_main, else: :not_on_main
      %{result | status: status, commits_ahead: ahead, commits_behind: behind, tip_pr: tip_pr(root, tip, git)}
    else
      _unknown -> result
    end
  rescue
    _error -> result
  end

  defp compare(result, _root, _git), do: result

  defp tip_pr(root, tip, git) do
    with {subject, 0} <- git.("git", ["-C", root, "show", "-s", "--format=%s", tip], stderr_to_stdout: true),
         [_, number] <- Regex.run(~r/\(#([1-9][0-9]*)\)$/, String.trim(subject)) || Regex.run(~r/^Merge pull request #([1-9][0-9]*) /, subject) do
      String.to_integer(number)
    else
      _unknown -> nil
    end
  end

  defp valid_sha(sha) when is_binary(sha) and byte_size(sha) == 40, do: if(Regex.match?(~r/^[0-9a-f]{40}$/, sha), do: sha)
  defp valid_sha(_sha), do: nil
end
