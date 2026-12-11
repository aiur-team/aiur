defmodule Aiur.LandingWatch.MergeGroupQuarantine do
  @moduledoc "Quarantines first unrelated base failures and repeated untouched merge-group failures; journal retries with bounded backoff, then files a fix ticket and auto-merging quarantine PR and requeues dropped approved PRs. OrchestratorGuard failures only file a ticket."

  alias Aiur.GitHub.{CIRecovery, PullRequests}

  alias Aiur.LandingWatch.{
    FlakeRecorder,
    Journal,
    MainRunEvidence,
    MergeGroupFailureProcessor,
    MergeGroupQuarantine.JobEvidence,
    MergeGroupQuarantine.ModuleQuarantine,
    MergeGroupQuarantineBlame,
    MergeGroupRequeue,
    QuarantineAnnotations,
    QuarantineEvidence,
    QuarantineRetry
  }

  alias Aiur.MainWatch
  require Logger
  alias Aiur.TestQuarantine.Detector

  @window_ms 24 * 60 * 60 * 1_000

  @spec process_completed([map()], [map()], String.t(), keyword()) :: :ok | {:error, term()}
  def process_completed(runs, observations, base, opts) do
    {:ok, cache} = Agent.start_link(fn -> %{} end)

    try do
      opts = Keyword.put(opts, :runner_degradation_cache, cache)

      opts =
        opts
        |> Keyword.put_new(:actions_read_fun, &CIRecovery.read/2)
        |> Keyword.put_new(:actions_jobs_fun, &CIRecovery.jobs/2)

      history = Keyword.get(opts, :main_history_fun, &main_history/0).()
      group_opts = opts |> Keyword.put(:changed_paths_cache, cache) |> Keyword.put(:red_on_main, QuarantineEvidence.red_on_main(history))
      group = runs |> Enum.filter(&eligible_run?/1) |> first_error(&claim_and_process_run(&1, base, group_opts))
      main = record_main_failures(history, opts)
      quarantine = quarantine_candidates(history, base, opts)
      requeue = retry_requeues(observations, opts)
      Enum.find([group, main, quarantine, requeue], :ok, &(&1 != :ok))
    after
      Agent.stop(cache)
    end
  end

  @doc "Merge-group run ids whose recorded failure is a quarantined test; their PRs are requeued, not reworked."
  @spec quarantined_run_ids(keyword()) :: [pos_integer()]
  def quarantined_run_ids(opts) do
    case Journal.state(opts) do
      {:ok, state} ->
        done = Map.get(state, "flakes", %{})

        state
        |> Map.get("failure_observations", [])
        |> Enum.filter(&(&1["source"] != "base" and &1["touched"] != true and Map.has_key?(done, quarantine_claim(&1["identity"]))))
        |> Enum.map(&MainRunEvidence.run_id(&1["run_url"]))
        |> Enum.reject(&is_nil/1)
        |> Enum.uniq()

      _ ->
        []
    end
  end

  defp first_error(items, fun) do
    Enum.reduce(items, :ok, fn item, first ->
      result = fun.(item)
      if first == :ok and match?({:error, _}, result), do: result, else: first
    end)
  end

  defp eligible_run?(%{"conclusion" => "failure", "id" => id} = run) when is_integer(id) do
    case MainRunEvidence.run_time(run) do
      {:ok, at_ms} -> recent?(at_ms, System.system_time(:millisecond))
      _ -> false
    end
  end

  defp eligible_run?(_run), do: false

  defp recent?(at_ms, now), do: is_integer(at_ms) and at_ms <= now and now - at_ms <= @window_ms

  defp claim_and_process_run(run, base, opts) do
    case Journal.claim_quarantine_merge_group_run(run["id"], opts) do
      {:ok, :already_claimed} ->
        :ok

      {:ok, :new} ->
        case process_run(run, base, opts) do
          :ok -> :ok
          {:error, _} = error -> release_run_claim(run["id"], opts, error)
        end

      {:error, _} = error ->
        error
    end
  end

  defp release_run_claim(run_id, opts, error) do
    case Journal.release_quarantine_merge_group_run(run_id, opts) do
      :ok -> error
      {:error, reason} -> {:error, {:quarantine_run_claim_release_failed, reason, error}}
    end
  end

  defp process_run(run, base, opts) do
    with prs when prs != [] <- run_prs(run, base),
         run = Map.put(run, "queue_prs", queue_prs(run, base, prs, opts)),
         {:ok, at_ms} <- MainRunEvidence.run_time(run),
         {:ok, jobs, found, evidence_complete?} <- JobEvidence.load(run["id"], opts),
         pr_caused? = MergeGroupQuarantineBlame.pr_caused_failure?(run, prs, jobs, base, cached_paths_opts(opts)),
         :ok <- record_guards(found.guards, run, opts) do
      tests = Enum.filter(found.tests, &is_binary(&1.path))

      case {pr_caused?, Enum.uniq_by(tests, & &1.module)} do
        {true, _} -> :ok
        {false, [_]} -> first_error(tests, &record_observations(&1, run, prs, at_ms, evidence_complete?, opts))
        {false, []} -> :ok
        {false, _modules} -> record_cascade(tests, run, prs, opts)
      end
    else
      [] -> :ok
      {:error, _} = error -> error
    end
  end

  defp record_cascade(tests, run, prs, opts) do
    {primary, cascades} = primary_module(tests)

    with {:ok, untouched_by_any_pr?} <- paths_leave_failure_unexplained?(primary, prs, opts) do
      if untouched_by_any_pr? do
        failure = Map.put(primary, :cascade_modules, cascades)
        recorder = Keyword.get(opts, :flake_recorder, &FlakeRecorder.record/4)
        recorder.(failure, run, [], Keyword.delete(opts, :issue_recorded_fun))
      else
        :ok
      end
    end
  end

  defp paths_leave_failure_unexplained?(failure, prs, opts) do
    changed_paths = Keyword.get(opts, :changed_paths_fun, &PullRequests.fetch_pull_request_changed_paths/2)

    Enum.reduce_while(prs, {:ok, false}, fn pr, {:ok, found_untouched?} ->
      case cached_changed_paths(pr, changed_paths, opts) do
        {:ok, paths} when is_list(paths) ->
          untouched? = not QuarantineEvidence.touched?(failure.path, paths)
          {:cont, {:ok, found_untouched? or untouched?}}

        {:error, _} = error ->
          {:halt, error}
      end
    end)
  end

  defp primary_module(tests) do
    grouped = Enum.group_by(tests, & &1.module)

    primary_module =
      tests
      |> Enum.map(& &1.module)
      |> Enum.uniq()
      |> Enum.max_by(&length(Map.fetch!(grouped, &1)))

    primary = grouped |> Map.fetch!(primary_module) |> List.first()
    cascades = grouped |> Map.keys() |> Enum.reject(&(&1 == primary_module)) |> Enum.sort()
    {primary, cascades}
  end

  defp record_guards(guards, run, opts) do
    recorder = Keyword.get(opts, :flake_recorder, &FlakeRecorder.record/4)
    guards |> Enum.uniq() |> first_error(&recorder.(&1, run, [], Keyword.delete(opts, :issue_recorded_fun)))
  end

  defp record_observations(failure, run, prs, at_ms, evidence_complete?, opts) do
    first_error(prs, &record_pr_observation(&1, failure, run, at_ms, prs, evidence_complete?, opts))
  end

  defp record_pr_observation(pr, failure, run, at_ms, prs, evidence_complete?, opts) do
    changed_paths = Keyword.get(opts, :changed_paths_fun, &PullRequests.fetch_pull_request_changed_paths/2)

    case cached_changed_paths(pr, changed_paths, opts) do
      {:ok, paths} when is_list(paths) ->
        row = group_row(pr, failure, run, at_ms, prs, opts, QuarantineEvidence.touched?(failure.path, paths), evidence_complete?)
        record_metric_and_quarantine(row, opts)

      {:error, _} = error ->
        error
    end
  end

  defp record_metric_and_quarantine(row, opts) do
    with :ok <- Journal.record_failure_metric_evidence(row, opts) do
      quarantine_record(row, opts)
    end
  end

  defp quarantine_record(%{"touched" => true} = row, opts), do: Journal.forget_failure_observation(row, opts)
  defp quarantine_record(row, opts), do: Journal.record_failure_observation(row, opts)

  defp group_row(pr, failure, run, at_ms, prs, opts, touched?, evidence_complete?) do
    identity = "#{failure.module} :: #{failure.name}"

    %{
      "identity" => identity,
      # A group failure while main fails the same test is the regression showing through, not flake evidence.
      "red_on_main" => identity in Keyword.get(opts, :red_on_main, []),
      "pr" => pr,
      "run_url" => run["html_url"],
      "head_sha" => run["head_sha"],
      "job_failure_set_complete" => evidence_complete?,
      "failure_class" => Map.get(failure, :class),
      "touched" => touched?,
      "at_ms" => at_ms,
      "path" => failure.path,
      "job" => failure.job,
      "excerpt" => failure.excerpt,
      "group_prs" => prs,
      "queue_prs" => run["queue_prs"] || prs
    }
  end

  defp cached_paths_opts(opts) do
    fetch = Keyword.get(opts, :changed_paths_fun, &PullRequests.fetch_pull_request_changed_paths/2)
    Keyword.put(opts, :changed_paths_fun, fn pr, _ -> cached_changed_paths(pr, fetch, opts) end)
  end

  defp cached_changed_paths(pr, changed_paths, opts) do
    case Keyword.get(opts, :changed_paths_cache) do
      cache when is_pid(cache) -> Agent.get_and_update(cache, &cached_path_result(&1, pr, changed_paths, Keyword.delete(opts, :changed_paths_cache)))
      _ -> changed_paths.(pr, opts)
    end
  end

  defp cached_path_result(entries, pr, changed_paths, opts) do
    case Map.fetch(entries, pr) do
      {:ok, result} ->
        {result, entries}

      :error ->
        result = changed_paths.(pr, opts)
        {result, Map.put(entries, pr, result)}
    end
  end

  defp record_main_failures(history, opts) do
    now = System.system_time(:millisecond)

    with {:ok, state} <- Journal.state(opts) do
      scanned = Map.get(state, "flakes", %{})
      retry_now = QuarantineRetry.now(opts)

      history
      |> Enum.filter(&(recent?(Map.get(&1, :completed_at), now) and failed_checks?(&1)))
      |> Enum.reject(&Map.has_key?(scanned, main_claim(&1)))
      |> Enum.filter(&QuarantineRetry.due?(state, main_claim(&1), retry_now))
      |> first_error(&record_main_entry(&1, opts))
    end
  end

  defp record_main_entry(entry, opts) do
    jobs_fun = Keyword.get(opts, :jobs_fun, &CIRecovery.jobs/2)

    if MainRunEvidence.degraded?(entry, opts, jobs_fun),
      do: record_degraded_main_entry(entry, opts),
      else: record_healthy_main_entry(entry, opts)
  end

  defp record_degraded_main_entry(entry, opts) do
    claim = main_claim(entry)

    case Journal.claim_flake(claim, opts) do
      {:ok, :already_claimed} -> :ok
      {:ok, :new} -> MergeGroupFailureProcessor.emit_runner_degraded(MainRunEvidence.run_id(MainRunEvidence.url(entry, nil)), opts)
      {:error, _} = error -> error
    end
  end

  defp record_healthy_main_entry(entry, opts) do
    claim = main_claim(entry)

    rows = MainRunEvidence.rows(entry)

    with {:ok, :new} <- Journal.claim_flake(claim, opts),
         {:ok, paths} <- if(rows == [], do: {:ok, []}, else: commit_paths(entry.sha, opts)),
         :ok <- record_main_guards(entry, opts),
         :ok <-
           rows
           |> Enum.map(&(&1 |> Map.put("touched", QuarantineEvidence.touched?(&1["path"], paths)) |> Map.put("checked_paths", paths)))
           |> first_error(&Journal.record_failure_observation(&1, opts)) do
      :ok
    else
      {:ok, :already_claimed} -> :ok
      # Released for a later poll, but only after the shared backoff: a failed read is not repeated every poll.
      {:error, _} = error -> QuarantineRetry.failed(claim, release_flake_claim(claim, error, opts), opts)
    end
  end

  defp failed_checks?(%{digest: %{checks: [_ | _]}, sha: sha}) when is_binary(sha), do: true
  defp failed_checks?(_entry), do: false

  defp main_claim(entry), do: "quarantine-base-scan :: #{entry.sha}"

  defp commit_paths(sha, opts) do
    case Keyword.get(opts, :commit_paths_fun, &fetch_commit_paths/2).(sha, opts) do
      {:ok, paths} when is_list(paths) -> {:ok, paths}
      {:error, _} = error -> error
      _ -> {:error, :invalid_commit_paths}
    end
  end

  defp fetch_commit_paths(sha, opts) do
    case CIRecovery.read("/commits/#{sha}", Keyword.put(opts, :caller, "landing_watch_quarantine_commit")) do
      {:ok, %{"files" => files}} when is_list(files) -> {:ok, Enum.map(files, & &1["filename"])}
      {:ok, _} -> {:error, :invalid_commit_files}
      {:error, _} = error -> error
    end
  end

  defp record_main_guards(%{digest: %{checks: checks}} = entry, opts) do
    with {:ok, found} <- QuarantineAnnotations.from_checks(Enum.map(checks, &{&1[:id], &1[:name]}), opts) do
      record_guards(found.guards, %{"id" => MainRunEvidence.run_id(MainRunEvidence.url(entry, nil)), "html_url" => MainRunEvidence.url(entry, nil)}, opts)
    end
  end

  defp main_history do
    if Process.whereis(MainWatch), do: Map.get(MainWatch.state(), :history, []), else: []
  end

  defp quarantine_candidates(history, base, opts) do
    with {:ok, state} <- Journal.state(opts) do
      rows = Map.get(state, "failure_observations", [])
      done = Map.get(state, "flakes", %{})
      tickets = Map.get(state, "flake_tickets", %{})
      now = QuarantineRetry.now(opts)

      rows
      |> candidates(history, System.system_time(:millisecond))
      |> Enum.reject(&Map.has_key?(done, quarantine_claim(&1.identity)))
      |> Enum.filter(&QuarantineRetry.due?(state, quarantine_claim(&1.identity), now))
      |> ModuleQuarantine.group()
      |> first_error(&ModuleQuarantine.quarantine_with_retry(&1, tickets, done, rows, base, opts))
    end
  end

  defp candidates(rows, history, now) do
    recent = Enum.filter(rows, &recent?(&1["at_ms"], now))
    recent = Enum.reject(recent, &(&1["touched"] == true or (&1["source"] != "base" and &1["red_on_main"] == true)))
    main = recent |> Enum.filter(&(&1["source"] == "base" and &1["touched"] != true)) |> Enum.map(& &1["identity"])

    repeated =
      case Detector.repeated(Enum.map(recent, &QuarantineEvidence.observation/1), now, fn _pr -> {:ok, []} end) do
        {:ok, found} -> Enum.map(found, & &1.identity)
        _ -> []
      end

    red = QuarantineEvidence.red_on_main(history)
    qualifying = main ++ Enum.reject(repeated, &(&1 in red))

    recent
    |> Enum.filter(&(&1["identity"] in qualifying and &1["touched"] != true))
    |> Enum.group_by(& &1["identity"])
    |> Enum.map(fn {identity, matching} ->
      matching = Enum.sort_by(matching, & &1["at_ms"], :desc)
      %{identity: identity, rows: matching, observations: Enum.map(matching, &QuarantineEvidence.observation/1)}
    end)
  end

  defp release_flake_claim(claim, error, opts) do
    case Journal.release_flake(claim, opts) do
      :ok -> error
      {:error, reason} -> {:error, {:quarantine_claim_release_failed, reason}}
    end
  end

  defp retry_requeues(observations, opts) do
    with {:ok, state} <- Journal.state(opts) do
      now = QuarantineRetry.now(opts)
      rows = Map.get(state, "failure_observations", [])

      state
      |> Map.get("flakes", %{})
      |> Map.keys()
      |> Enum.filter(&(String.starts_with?(&1, "quarantine-requeue :: ") and QuarantineRetry.due?(state, &1, now)))
      |> first_error(&requeue_pending(&1, rows, observations, opts))
    end
  end

  defp requeue_pending("quarantine-requeue :: " <> identity = key, rows, observations, opts) do
    case requeue_dropped(identity, rows, observations, opts) do
      :ok -> with :ok <- Journal.release_flake(key, opts), do: QuarantineRetry.succeeded(key, opts)
      {:error, _} = error -> QuarantineRetry.failed(key, error, opts)
    end
  end

  defp requeue_dropped(identity, rows, observations, opts) do
    rows
    |> Enum.filter(&(&1["identity"] == identity and is_list(&1["group_prs"]) and &1["group_prs"] != [] and is_integer(MainRunEvidence.run_id(&1["run_url"]))))
    |> Enum.uniq_by(& &1["run_url"])
    |> first_error(fn row ->
      run = %{"id" => MainRunEvidence.run_id(row["run_url"])}
      MergeGroupRequeue.requeue_group_prs(row["group_prs"], observations, run, "a quarantined flaky test (#{identity})", opts)
    end)
  end

  defp quarantine_claim(identity), do: ModuleQuarantine.claim(identity)

  defp run_prs(run, base) do
    prefix = "gh-readonly-queue/#{base}/"
    branch = run["head_branch"] || ""
    if String.starts_with?(branch, prefix), do: pr_numbers(branch), else: []
  end

  # The branch names only the PR its group was built for, but the group also carries every PR queued
  # ahead. Failures in groups that share such a PR are not independent flake evidence (#6362).
  # Advisory like blame: unreadable history keeps the branch PRs alone.
  defp queue_prs(%{"head_sha" => sha} = run, base, prs, opts) when is_binary(sha) do
    read = Keyword.get(opts, :actions_read_fun, &CIRecovery.read/2)

    case read.("/compare/#{base}...#{sha}", Keyword.put(opts, :caller, "landing_watch_quarantine_queue_prs")) do
      {:ok, %{"commits" => commits}} when is_list(commits) ->
        Enum.uniq(prs ++ Enum.flat_map(commits, &squash_pr/1))

      other ->
        Logger.warning("merge-group membership unavailable; using the branch PR run=#{run["id"]} result=#{inspect(other, limit: 5)}")
        prs
    end
  end

  defp queue_prs(_run, _base, prs, _opts), do: prs

  defp squash_pr(%{"commit" => %{"message" => message}}) when is_binary(message) do
    case Regex.run(~r/\(#(\d+)\)\s*$/, message |> String.split("\n", parts: 2) |> hd(), capture: :all_but_first) do
      [number] -> [String.to_integer(number)]
      _ -> []
    end
  end

  defp squash_pr(_commit), do: []

  defp pr_numbers(branch), do: Regex.scan(~r/pr-(\d+)-/, branch, capture: :all_but_first) |> List.flatten() |> Enum.map(&String.to_integer/1) |> Enum.uniq()
end
