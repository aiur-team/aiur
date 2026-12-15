defmodule Aiur.MainWatch.FixerEvidence do
  @moduledoc false
  alias Aiur.GitHub.{Access, CIRecovery}
  alias Aiur.MainWatch.{FixerCommands, FixerImpact, Suspects}

  @max_response_bytes 4_194_304
  @write_reserve 8
  @failures ~w(failure timed_out action_required startup_failure)

  @spec collect(map(), keyword()) :: map()
  def collect(observation, opts) do
    case Keyword.get(opts, :fixer_context) do
      %{runs: runs, commits: commits, branch: branch, early_merges: early} ->
        opts = reserve_writes(opts)
        failed_runs = failed_runs(observation, runs)
        green = last_green(observation.sha, failed_runs, runs, commits, branch)
        {jobs, jobs_complete} = jobs(failed_runs, opts)
        commands = FixerCommands.from_workflows(failed_runs, jobs, observation.sha, opts)
        commands = if commands == [] and not browser_failure?(jobs), do: List.wrap(command(observation.sha, opts)), else: commands
        paths = test_paths(jobs, observation.digest.tests)
        suspects = suspects(green, observation.sha, commits, early, opts)
        prs = FixerImpact.annotate(suspects.pull_requests, paths, observation.sha, jobs_complete, opts)

        %{last_green_sha: green, jobs: jobs, jobs_complete: jobs_complete, suspects: prs, suspects_complete: suspects.complete, commands: commands}

      _ ->
        previous = Map.get(observation, :suspect_merges, [])
        prs = if is_map(previous), do: Map.get(previous, :pull_requests, []), else: previous
        %{last_green_sha: Map.get(observation, :last_green_sha), jobs: [], jobs_complete: false, suspects: prs, suspects_complete: false, commands: []}
    end
  end

  defp reserve_writes(opts) do
    case Keyword.get(opts, :main_watch_requests_left) do
      remaining when is_function(remaining, 0) ->
        request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)

        Keyword.put(opts, :request_fun, fn call -> evidence_request(call, remaining, request) end)

      _ ->
        opts
    end
  end

  defp evidence_request(call, remaining, request) do
    if remaining.() > @write_reserve, do: request.(call), else: {:error, :main_watch_evidence_budget_exhausted}
  end

  defp failed_runs(observation, runs) do
    fingerprints = Map.get(observation, :run_fingerprint, [])

    Enum.filter(runs, fn run ->
      run.sha == observation.sha and run.status == "completed" and run.conclusion in @failures and
        Enum.any?(fingerprints, fn fingerprint ->
          is_tuple(fingerprint) and tuple_size(fingerprint) >= 3 and elem(fingerprint, 1) == run.id and elem(fingerprint, 2) == run.attempt
        end)
    end)
  end

  defp last_green(red, failed_runs, runs, commits, branch) do
    names = Enum.map(failed_runs, & &1.name)
    candidates = Enum.drop_while(commits, &(&1 != red))
    red_completed = failed_runs |> Enum.map(& &1.completed_at) |> Enum.filter(&is_integer/1) |> Enum.min(fn -> nil end)

    Enum.find(candidates, fn sha ->
      cutoff = if sha == red, do: red_completed, else: :earlier_commit

      names != [] and
        Enum.all?(names, fn name ->
          successful_run?(runs, sha, branch, name, cutoff)
        end)
    end)
  end

  defp successful_run?(runs, sha, branch, name, cutoff) do
    Enum.any?(runs, fn run ->
      run.sha == sha and run.name == name and run.event == "push" and run.head_branch == branch and run.status == "completed" and run.conclusion == "success" and
        before_cutoff?(run.completed_at, cutoff)
    end)
  end

  defp before_cutoff?(_completed, :earlier_commit), do: true
  defp before_cutoff?(completed, cutoff) when is_integer(completed) and is_integer(cutoff), do: completed < cutoff
  defp before_cutoff?(_, _), do: false

  defp jobs([], _opts), do: {[], false}

  defp jobs(runs, opts) do
    Enum.reduce(runs, {[], true}, fn run, {acc, complete} ->
      case CIRecovery.jobs_for_attempt(run.id, run.attempt, opts) do
        {:ok, entries, covered} ->
          failed = Enum.filter(entries, &(is_map(&1) and &1["conclusion"] in @failures))
          results = Enum.map(failed, &Map.put(job(&1, opts), :run_id, run.id))
          {acc ++ results, complete and complete_jobs?(covered, entries, failed, results)}

        {:error, _} ->
          {acc, false}
      end
    end)
  end

  defp complete_jobs?(covered, entries, failed, results) do
    covered and Enum.all?(entries, &is_map/1) and failed != [] and Enum.all?(results, &(&1.available and not &1.truncated and &1.lines != []))
  end

  defp job(%{"id" => id, "name" => name} = job, opts) when is_integer(id) and is_binary(name) do
    request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
    limited = fn call -> request.(Map.put(call, :max_response_bytes, @max_response_bytes)) end
    opts = opts |> Keyword.put(:request_fun, limited) |> Keyword.put(:caller, "main_watch_fixer_evidence")
    steps = if is_list(job["steps"]), do: Enum.filter(job["steps"], &is_map/1), else: []

    case CIRecovery.read("/actions/jobs/#{id}/logs", opts) do
      {:ok, log} when is_binary(log) ->
        if String.valid?(log) do
          {lines, truncated} = failure_lines(log)
          %{name: name, steps: steps, lines: lines, available: true, truncated: truncated}
        else
          %{name: name, steps: steps, lines: [], available: false, truncated: false}
        end

      _ ->
        %{name: name, steps: steps, lines: [], available: false, truncated: false}
    end
  end

  defp job(job, _opts), do: %{name: job["name"] || "unknown job", steps: [], lines: [], available: false, truncated: false}

  defp browser_failure?(jobs), do: Enum.any?(jobs, fn job -> Enum.any?(job.lines, &String.contains?(&1.excerpt, ["✘", "×"])) end)

  defp failure_lines(log) do
    {_group, lines} =
      log
      |> String.split("\n")
      |> Enum.reduce({nil, []}, fn line, {group, lines} ->
        line = clean_line(line)

        case group_path(line) do
          {:group, path} -> {path, lines}
          :end_group -> {nil, lines}
          :line -> {group, record_failure(line, group, lines)}
        end
      end)

    lines = lines |> Enum.reverse() |> Enum.uniq_by(& &1.excerpt)
    {Enum.take(lines, 20), length(lines) > 20}
  end

  defp group_path(line) do
    case Regex.run(~r/##\[group\].*?\s:\s+test(?::\S+)?\s+(\S+)\s*$/u, line, capture: :all_but_first) do
      [path] -> if safe_path?(path), do: {:group, path}, else: {:group, nil}
      _ -> if String.contains?(line, "##[endgroup]"), do: :end_group, else: :line
    end
  end

  defp record_failure(line, group, lines) do
    if Regex.match?(~r/(?:✘|×|\bFAIL\b)/u, line), do: append_failure(line, group, lines), else: lines
  end

  defp append_failure(line, group, lines) do
    case test_path(line) do
      path when is_binary(path) ->
        path = if group && not String.starts_with?(path, group <> "/"), do: Path.join(group, path), else: path
        [%{excerpt: String.slice(line, 0, 400), path: path} | lines]

      _ ->
        lines
    end
  end

  defp clean_line(line) do
    line
    |> String.replace(~r/(?:\e|\^\[)\[[0-9;]*[A-Za-z]/, "")
    |> String.replace(~r/^\d{4}-\d\d-\d\dT\S+\s*/, "")
    |> String.trim()
    |> String.replace("`", "'")
  end

  defp test_path(line) do
    case Regex.run(~r{(?:^|\s)([^\s:]+\.(?:[cm]?[jt]sx?|exs|py))(?=:\d+|\s|$)}u, line, capture: :all_but_first) do
      [path] -> String.trim_leading(path, "./")
      _ -> nil
    end
  end

  defp test_paths(jobs, digest_tests) do
    from_logs = for job <- jobs, line <- job.lines, is_binary(line.path), do: line.path
    from_digest = if is_list(digest_tests), do: Enum.map(digest_tests, &Map.get(&1, :path)), else: []
    Enum.uniq(Enum.filter(from_logs ++ from_digest, &is_binary/1))
  end

  defp suspects(nil, _red, _commits, _early, _opts), do: %{pull_requests: [], complete: false}

  defp suspects(green, red, commits, early, opts) do
    Suspects.fetch(green, red, commits, early, Keyword.put(opts, :fixer_merge_commits_only, true))
  end

  defp command(sha, opts) do
    case read_file("package.json", sha, opts) do
      {:ok, body} -> javascript_command(body, sha, opts)
      :missing -> non_javascript_command(sha, opts)
      _ -> nil
    end
  end

  defp javascript_command(body, sha, opts) do
    with {:ok, %{"scripts" => %{"test" => test}} = package} when is_binary(test) and test != "" <- Jason.decode(body),
         manager when is_binary(manager) <- package_manager(package["packageManager"], sha, opts) do
      manager <> " test"
    else
      _ -> nil
    end
  end

  defp package_manager(value, _sha, _opts) when is_binary(value) do
    case String.split(value, "@", parts: 2) do
      [manager, _version] when manager in ~w(pnpm npm yarn bun) -> manager
      _ -> nil
    end
  end

  defp package_manager(_, sha, opts) do
    Enum.find_value([{"pnpm-lock.yaml", "pnpm"}, {"yarn.lock", "yarn"}, {"package-lock.json", "npm"}, {"bun.lock", "bun"}], fn {file, manager} ->
      if match?({:ok, _}, read_file(file, sha, opts)), do: manager
    end)
  end

  defp non_javascript_command(sha, opts) do
    Enum.find_value([{"mix.exs", "mix test"}, {"Cargo.toml", "cargo test"}, {"go.mod", "go test ./..."}], fn {file, command} ->
      if match?({:ok, _}, read_file(file, sha, opts)), do: command
    end)
  end

  @spec read_file(String.t(), String.t(), keyword()) :: {:ok, String.t()} | :missing | :unknown
  def read_file(path, sha, opts) do
    if safe_path?(path), do: fetch_file(path, sha, opts), else: :unknown
  end

  defp safe_path?(path) do
    path != "" and Path.type(path) == :relative and Enum.all?(String.split(path, "/"), &(&1 not in ["", ".", ".."]))
  end

  defp fetch_file(path, sha, opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      encoded = URI.encode(path, &(&1 == ?/ or URI.char_unreserved?(&1)))
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/contents/#{encoded}?" <> URI.encode_query(%{ref: sha})
      request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)

      case request.(%{method: :get, url: url, token: token, caller: "main_watch_fixer_evidence", max_response_bytes: @max_response_bytes}) do
        {:ok, %{status: 200, body: %{"encoding" => "base64", "content" => content}}} when is_binary(content) -> decode_file(content)
        {:ok, %{status: 404}} -> :missing
        _ -> :unknown
      end
    else
      _ -> :unknown
    end
  end

  defp decode_file(content) do
    case Base.decode64(String.replace(content, ~r/\s/, "")) do
      {:ok, text} -> if String.valid?(text), do: {:ok, text}, else: :unknown
      :error -> :unknown
    end
  end
end
