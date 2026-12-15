defmodule Aiur.MainWatch.GitHub do
  @moduledoc "Bounded base-branch Actions observations through the governed GitHub transport."
  alias Aiur.CI.FailureDigest
  alias Aiur.Events.GithubCIPoller.Evaluation
  alias Aiur.GitHub.{Access, Config, PullRequests}
  alias Aiur.MainWatch.{Backfill, State, WorkflowVerdicts}

  @max_run_pages 10
  @active_statuses ["queued", "in_progress", "waiting", "requested", "pending"]

  @spec poll(String.t(), [String.t()], keyword()) :: {:ok, map()} | {:error, term()}
  def poll(branch, workflows, opts \\ []) do
    poll_once(branch, workflows, opts)
  end

  defp poll_once(branch, workflows, opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         {:ok, commit_window, commit_etag} <- commits(owner, repo, branch, token, opts),
         {commits, dates} = commit_window,
         {:ok, {runs, merge_groups}} <- runs(owner, repo, branch, commits, dates, workflows, token, opts),
         {:ok, release_runs} <- release_runs(owner, repo, branch, token, opts),
         {watched_workflows, required_workflows, retained_failures, retained_anchor} = WorkflowVerdicts.requirements(commits, runs, workflows, Keyword.get(opts, :history, [])),
         {:ok, {observations, check_failures, required_workflows}} <- observations(commits, runs, merge_groups, workflows, required_workflows, retained_failures, retained_anchor, opts) do
      {:ok,
       %{
         observations: observations,
         watched_workflows: Enum.uniq(watched_workflows ++ check_failures),
         required_workflows: required_workflows,
         runs: runs,
         release_runs: release_runs,
         merge_groups: merge_groups,
         commits: commits,
         commit_dates: dates,
         commit_etag: commit_etag,
         actions_write: Keyword.get_lazy(opts, :actions_write, fn -> actions_write?(opts) end)
       }}
    end
  end

  defp release_runs(owner, repo, branch, token, opts) do
    url = "#{Access.base_url()}/repos/#{owner}/#{repo}/actions/runs?" <> URI.encode_query(%{branch: branch, per_page: 100})

    case request_fun(opts).(github_request(token, "main_watch_release_runs", opts) |> Map.put(:url, url)) do
      {:ok, %{status: 200, body: %{"workflow_runs" => runs}}} when is_list(runs) ->
        {:ok, runs |> Enum.filter(&release_run?/1) |> Enum.map(&normalize/1)}

      {:ok, %{status: 200}} ->
        {:error, :invalid_release_runs}

      {:ok, response} ->
        {:error, request_error(response, "main_watch_release_runs", opts)}

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end

  defp release_run?(run) do
    run["status"] == "completed" and run["name"] in ["nightly-release", "release-npm"]
  end

  @spec actions_write?(keyword()) :: boolean()
  def actions_write?(opts \\ []) do
    if Access.app_configured?() do
      app_actions_write?(opts)
    else
      # For a PAT, only an eligible rerun can confirm Actions write access.
      match?({:ok, _}, Access.require_token(opts))
    end
  end

  defp app_actions_write?(opts) do
    with {:ok, key} <- Access.app_private_key(),
         jwt = Access.app_jwt(key, Access.app_id()),
         url = "#{Access.base_url()}/app/installations/#{Access.installation_id()}",
         request = %{
           method: :get,
           url: url,
           token: jwt,
           caller: "main_watch_permissions",
           credential_pinned?: true,
           credential_id: "github_app",
           credential_class: "github_app_jwt"
         },
         {:ok, %{status: 200, body: installation}} when is_map(installation) <- request_fun(opts).(request) do
      permissions = installation["permissions"]
      is_map(permissions) and permissions["actions"] == "write"
    else
      _ -> false
    end
  end

  @spec rerun(pos_integer(), keyword()) :: :ok | {:error, term()}
  def rerun(id, opts \\ [])

  def rerun(id, opts) when is_integer(id) and id > 0 do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request = %{method: :post, url: "#{Access.base_url()}/repos/#{owner}/#{repo}/actions/runs/#{id}/rerun", token: token, body: %{}, caller: "main_watch_canary"}

      case request_fun(opts).(request) do
        {:ok, %{status: 201}} -> :ok
        {:ok, response} -> rerun_error(response)
        {:error, reason} -> {:error, Access.classify_error({:error, reason})}
      end
    end
  end

  def rerun(_, _), do: {:error, :invalid_actions_run_id}

  @spec rerun_failed_jobs(pos_integer(), keyword()) :: :ok | {:error, term()}
  def rerun_failed_jobs(id, opts \\ [])

  def rerun_failed_jobs(id, opts) when is_integer(id) and id > 0 do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request = %{method: :post, url: "#{Access.base_url()}/repos/#{owner}/#{repo}/actions/runs/#{id}/rerun-failed-jobs", token: token, body: %{}, caller: "main_watch_single_test_rerun"}

      case request_fun(opts).(request) do
        {:ok, %{status: status}} when status in [201, 202] -> :ok
        {:ok, response} -> rerun_error(response)
        {:error, reason} -> {:error, Access.classify_error({:error, reason})}
      end
    end
  end

  def rerun_failed_jobs(_, _), do: {:error, :invalid_actions_run_id}

  defp rerun_error(response) do
    reason = Access.github_status_error(response)

    if match?({:github, :http, %{status: 403}}, reason) and
         Access.response_message(response) == "Resource not accessible by personal access token" and not Access.app_configured?(),
       do: {:error, :actions_write_unavailable},
       else: {:error, reason}
  end

  @spec changed_paths(String.t(), keyword()) :: {:ok, [String.t()]} | {:error, term()}
  def changed_paths(sha, opts) when is_binary(sha) and sha != "" do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/commits/#{URI.encode(sha)}"

      case request_fun(opts).(github_request(token, "main_watch_commit_files", opts) |> Map.put(:url, url)) do
        {:ok, %{status: 200, body: %{"files" => files}} = response} when is_list(files) ->
          commit_paths(files, response)

        {:ok, response} ->
          {:error, request_error(response, "main_watch_commit_files", opts)}

        {:error, reason} ->
          {:error, Access.classify_error({:error, reason})}
      end
    end
  end

  def changed_paths(_, _), do: {:error, :invalid_main_commit_sha}

  defp commit_paths(files, response) do
    if Access.parse_next_page_url(Map.get(response, :headers, [])) do
      {:error, :main_commit_files_incomplete}
    else
      collect_commit_paths(files)
    end
  end

  defp collect_commit_paths(files) do
    Enum.reduce_while(files, {:ok, []}, fn
      %{} = file, {:ok, paths} ->
        file_paths = [Map.get(file, "filename"), Map.get(file, "previous_filename")] |> Enum.reject(&is_nil/1)

        if file_paths != [] and Enum.all?(file_paths, &(is_binary(&1) and &1 != "")) do
          {:cont, {:ok, paths ++ file_paths}}
        else
          {:halt, {:error, :invalid_main_commit_files}}
        end

      _, _ ->
        {:halt, {:error, :invalid_main_commit_files}}
    end)
  end

  defp commits(owner, repo, branch, token, opts) do
    url = "#{Access.base_url()}/repos/#{owner}/#{repo}/commits?" <> URI.encode_query(%{sha: branch, per_page: 20})

    retained_commits = Keyword.get(opts, :commits)
    retained_dates = Keyword.get(opts, :commit_dates)
    etag = retained_etag(retained_commits, retained_dates, opts)

    request = github_request(token, "main_watch_commits", opts) |> Map.put(:url, url)
    request = if etag, do: Map.put(request, :etag, etag), else: request

    # Read only the first page: the window is the newest 20 commits, so its `rel="next"` link is expected.
    case request_fun(opts).(request) do
      {:ok, %{status: 200, body: commits} = response} when is_list(commits) ->
        commit_response({:ok, commits, response_etag(response) || etag}, retained_commits, retained_dates)

      {:ok, %{status: 304} = response} ->
        commit_response({:not_modified, response_etag(response) || etag}, retained_commits, retained_dates)

      {:ok, response} ->
        {:error, request_error(response, "main_watch_commits", opts)}

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end

  # A validator is only safe to send when its snapshot can answer a 304.
  defp retained_etag(commits, dates, opts) when is_list(commits) and is_list(dates) and length(commits) == length(dates) do
    case Keyword.get(opts, :commit_etag) do
      etag when is_binary(etag) and etag != "" -> etag
      _absent -> nil
    end
  end

  defp retained_etag(_commits, _dates, _opts), do: nil

  defp response_etag(response), do: Access.header(Map.get(response, :headers, []), "etag")

  defp commit_response({:ok, commits, etag}, _retained_commits, _retained_dates) do
    if Enum.all?(commits, &(is_map(&1) and is_binary(&1["sha"]))) do
      window = Enum.take(commits, 20)
      dates = Enum.map(window, &timestamp(get_in(&1, ["commit", "committer", "date"])))
      {:ok, {Enum.map(window, & &1["sha"]), dates}, etag}
    else
      {:error, :invalid_main_commits}
    end
  end

  defp commit_response({:not_modified, etag}, commits, dates)
       when is_list(commits) and is_list(dates),
       do: {:ok, {commits, dates}, etag}

  defp commit_response({:not_modified, _etag}, _commits, _dates),
    do: {:error, :main_commits_not_modified_without_snapshot}

  defp runs(owner, repo, branch, commits, dates, workflows, token, opts) do
    url = "#{Access.base_url()}/repos/#{owner}/#{repo}/actions/runs?" <> URI.encode_query(%{branch: branch, event: "push", per_page: 100})

    queue_url = "#{Access.base_url()}/repos/#{owner}/#{repo}/actions/runs?" <> URI.encode_query(%{event: "merge_group", per_page: 100})

    with {:ok, push_runs} <- runs_page(url, token, dates, opts),
         {:ok, queue_runs} <- runs_page(queue_url, token, dates, opts) do
      # A queue success ran the full matrix on the exact SHA that landed, so it stands in for a superseded push run (#5758).
      # Queue failures stay out: a failed group's SHA can still land through a later passing group (#4663).
      landed = Enum.filter(queue_runs, &(queue_run?(&1, branch, workflows) and &1["head_sha"] in commits and &1["status"] == "completed" and &1["conclusion"] == "success"))
      # Active queue runs are reported for the sweep only; they never count as main coverage.
      merge_groups = Enum.filter(queue_runs, &(queue_run?(&1, branch, workflows) and &1["status"] in @active_statuses))
      {:ok, {sort_normalized(Enum.filter(push_runs, &watched?(&1, commits, branch, workflows)) ++ landed), sort_normalized(merge_groups)}}
    end
  end

  defp runs_page(url, token, dates, opts, page \\ 1, previous \\ []) do
    caller = Keyword.get(opts, :request_caller, "main_watch_runs")

    page_url = if page == 1, do: url, else: url <> "&page=#{page}"

    case request_fun(opts).(github_request(token, caller, opts) |> Map.put(:url, page_url)) do
      {:ok, %{status: 200, body: %{"workflow_runs" => runs}} = response} when is_list(runs) ->
        next = Access.parse_next_page_url(Map.get(response, :headers, []))
        collect_runs(next, runs, previous, page, {url, token, dates, opts})

      {:ok, %{status: 200}} ->
        {:error, :invalid_main_runs}

      {:ok, response} ->
        {:error, request_error(response, caller, opts)}

      {:error, reason} ->
        {:error, Access.classify_error({:error, reason})}
    end
  end

  # A merge-queue commit may have no push run. Follow the listing until it
  # covers the commit window or ends, with a cap to preserve the poll budget.
  defp collect_runs(next, runs, previous, page, {url, token, dates, opts}) do
    created_at = Enum.map(runs, &timestamp(&1["created_at"]))

    cond do
      is_nil(next) -> {:ok, finish_runs(runs, previous)}
      not valid_window?(dates, created_at) -> {:error, :main_runs_incomplete}
      Enum.min(created_at) <= Enum.min(dates) -> {:ok, finish_runs(runs, previous)}
      page == @max_run_pages -> {:error, :main_runs_incomplete}
      true -> runs_page(url, token, dates, opts, page + 1, [runs | previous])
    end
  end

  defp valid_window?(dates, created_at), do: dates != [] and created_at != [] and Enum.all?(dates ++ created_at, &is_integer/1)

  defp finish_runs(runs, previous), do: [runs | previous] |> Enum.reverse() |> Enum.concat() |> Enum.uniq_by(& &1["id"])

  defp watched?(run, commits, branch, workflows) do
    branch_event? = run["event"] == "push" and run["head_branch"] == branch

    run["head_sha"] in commits and branch_event? and (workflows == [] or run["name"] in workflows)
  end

  defp queue_run?(run, branch, workflows), do: queue_branch?(run, branch) and (workflows == [] or run["name"] in workflows)

  defp queue_branch?(run, branch),
    do: run["event"] == "merge_group" and is_binary(run["head_branch"]) and String.starts_with?(run["head_branch"], "gh-readonly-queue/#{branch}/")

  defp sort_normalized(runs), do: runs |> Enum.map(&normalize/1) |> Enum.sort_by(& &1.id, :desc)

  defp normalize(run),
    do: %{
      id: run["id"],
      sha: run["head_sha"],
      name: run["name"],
      suite_id: run["check_suite_id"],
      status: run["status"],
      conclusion: run["conclusion"],
      attempt: run["run_attempt"] || 1,
      event: run["event"],
      head_branch: run["head_branch"],
      started_at: timestamp(run["created_at"]),
      completed_at: timestamp(run["updated_at"]),
      url: run["html_url"]
    }

  defp observations(commits, runs, merge_groups, workflows, required_workflows, retained_failures, retained_anchor, opts) do
    primary = Backfill.prioritize(commits, &failed_workflow?(newest_completed_workflow_runs(runs, &1, workflows)))

    case Enum.reduce_while(Enum.reverse(primary), {:ok, [], retained_failures, retained_anchor, required_workflows}, &append_observation(&1, &2, runs, merge_groups, workflows, opts)) do
      {:ok, observations, failures, _anchor, required} ->
        older = Backfill.older_green(commits, primary, opts, &older_observation(&1, &2, runs, merge_groups, workflows, required))
        {:ok, {older ++ observations, failures, required}}

      error ->
        error
    end
  end

  defp older_observation(sha, opts, runs, merge_groups, workflows, required) do
    latest = newest_completed_workflow_runs(runs, sha, workflows)
    if latest != [] and configured_workflows_complete?(runs ++ merge_groups, sha, Map.get(required, sha, workflows)), do: cached_observation(sha, latest, opts)
  end

  defp append_observation(sha, {:ok, acc, failures, anchor, required_workflows}, runs, merge_groups, workflows, opts) do
    push_latest = newest_completed_workflow_runs(runs, sha, workflows)
    latest = if push_latest == [], do: newest_completed_workflow_runs(merge_groups, sha, workflows), else: push_latest
    names = for run <- runs ++ merge_groups, run.sha == sha, do: run.name
    required = if workflows == [], do: Enum.uniq(failures ++ anchor ++ names), else: workflows
    required_workflows = Map.put(required_workflows, sha, required)
    complete? = configured_workflows_complete?(runs ++ merge_groups, sha, required)

    if latest != [] and (complete? or failures == [] or failed_workflow?(latest)) do
      append_evidence(cached_observation(sha, latest, opts), complete?, acc, failures, anchor, required_workflows)
    else
      {:cont, {:ok, acc, failures, anchor, required_workflows}}
    end
  end

  defp append_evidence({:ok, observation}, complete?, acc, failures, anchor, required) do
    case State.observation_status(observation) do
      :red ->
        failures = Enum.uniq(failures ++ observation.failed_workflows)
        {:cont, {:ok, acc ++ [observation], failures, failures, required}}

      :green when complete? ->
        {:cont, {:ok, acc ++ [observation], [], green_anchor(observation, failures, anchor), required}}

      _ ->
        {:cont, {:ok, acc, failures, anchor, required}}
    end
  end

  defp append_evidence({:error, :incomplete_main_checks}, _complete?, acc, failures, anchor, required), do: {:cont, {:ok, acc, failures, anchor, required}}
  defp append_evidence(error, _complete?, _acc, _failures, _anchor, _required), do: {:halt, error}

  defp green_anchor(_observation, [_ | _] = failures, _anchor), do: failures
  defp green_anchor(_observation, [], [_ | _] = anchor), do: anchor
  defp green_anchor(observation, [], []), do: Enum.map(observation.run_fingerprint, &elem(&1, 0))

  defp newest_completed_workflow_runs(runs, sha, workflows) do
    runs
    |> Enum.filter(&(&1.sha == sha and &1.status == "completed" and &1.conclusion not in [nil, "cancelled"] and (workflows == [] or &1.name in workflows)))
    |> Enum.sort_by(&{&1.completed_at || 0, &1.id}, :desc)
    |> Enum.uniq_by(& &1.name)
  end

  defp failed_workflow?(runs), do: Enum.any?(runs, &(&1.conclusion in ~w(failure timed_out action_required startup_failure stale)))

  defp configured_workflows_complete?(_runs, _sha, []), do: true

  defp configured_workflows_complete?(runs, sha, workflows) do
    completed = runs |> Enum.filter(&(&1.sha == sha and &1.status == "completed" and &1.conclusion not in [nil, "cancelled"])) |> MapSet.new(& &1.name)
    Enum.all?(workflows, &MapSet.member?(completed, &1))
  end

  defp cached_observation(sha, runs, opts) do
    fingerprint = Enum.map(runs, &{&1.name, &1.id, &1.attempt, &1.suite_id, &1.status, &1.conclusion, &1.started_at, &1.completed_at}) |> Enum.sort()
    cached = Enum.find(Keyword.get(opts, :history, []), &(&1.sha == sha and Map.get(&1, :run_fingerprint) == fingerprint))
    fields = [:sha, :event, :started_at, :completed_at, :checks, :digest, :failed_workflow, :failed_workflows, :details_incomplete, :run_urls, :suspect_merges, :run_fingerprint]

    # Entries cached before non-blocking checks were excluded must be rebuilt.
    if is_map(cached) and Enum.all?(fields, &Map.has_key?(cached, &1)) and not cached.details_incomplete and not Enum.any?(cached.checks, &Evaluation.non_blocking_name?(&1.name)) do
      {:ok, Map.take(cached, fields)}
    else
      with {:ok, observation} <- observation(sha, runs, opts), do: {:ok, Map.put(observation, :run_fingerprint, fingerprint)}
    end
  end

  defp observation(sha, runs, opts) do
    suites = Enum.map(runs, & &1.suite_id)

    with true <- Enum.all?(suites, &is_integer/1) and Enum.all?(runs, &is_integer(&1.completed_at)),
         {:ok, ci} <- PullRequests.fetch_commit_ci_status(sha, opts),
         all_checks = latest_checks(ci.check_runs, suites),
         checks = Enum.filter(all_checks, &(&1["status"] == "completed")),
         ci = %{ci | check_runs: checks},
         complete? = checks != [] and length(checks) == length(all_checks) and failed_runs_have_checks?(runs, checks),
         decisive? = failed_workflow?(runs) or Enum.any?(checks, &(&1["conclusion"] in ~w(failure timed_out action_required startup_failure stale))),
         true <- complete? or decisive?,
         {:ok, digest} <- digest(sha, ci, checks, suites, opts, complete?) do
      {:ok,
       %{
         sha: sha,
         event: runs |> Enum.map(& &1.event) |> Enum.uniq() |> List.first(),
         started_at:
           runs
           |> Enum.filter(&(&1.conclusion in ["failure", "timed_out", "startup_failure"]))
           |> Enum.map(& &1.started_at)
           |> Enum.reject(&is_nil/1)
           |> Enum.min(fn -> nil end),
         completed_at: runs |> Enum.map(& &1.completed_at) |> Enum.max(),
         checks: Enum.map(checks, &%{name: &1["name"], conclusion: &1["conclusion"]}),
         digest: digest,
         failed_workflow: failed_workflow?(runs),
         failed_workflows: failed_workflow_names(runs, checks),
         details_incomplete: not complete? or digest.tests == :unknown,
         run_urls: Enum.map(runs, & &1.url),
         suspect_merges: []
       }}
    else
      false -> {:error, :incomplete_main_checks}
      error -> error
    end
  end

  defp digest(_sha, _ci, _checks, _suites, _opts, false), do: {:ok, %FailureDigest{tests: :unknown}}
  defp digest(sha, ci, _checks, suites, opts, true), do: FailureDigest.build_from_ci(sha, ci, Keyword.put(opts, :check_suite_ids, suites))

  defp failed_runs_have_checks?(runs, checks) do
    Enum.all?(runs, fn run ->
      not failed_workflow?([run]) or Enum.any?(checks, &(get_in(&1, ["check_suite", "id"]) == run.suite_id and &1["conclusion"] in ~w(failure timed_out action_required startup_failure stale)))
    end)
  end

  defp failed_workflow_names(runs, checks) do
    suites = for check <- checks, check["conclusion"] in ~w(failure timed_out action_required startup_failure stale), do: get_in(check, ["check_suite", "id"])
    runs |> Enum.filter(&(&1.suite_id in suites or &1.conclusion in ~w(failure timed_out action_required startup_failure stale))) |> Enum.map(& &1.name) |> Enum.uniq()
  end

  defp latest_checks(checks, suites) do
    checks
    |> Enum.filter(&(get_in(&1, ["check_suite", "id"]) in suites and get_in(&1, ["app", "slug"]) == "github-actions"))
    |> Enum.reject(&Evaluation.non_blocking_name?(&1["name"]))
    |> Enum.sort_by(& &1["id"], :desc)
    |> Enum.uniq_by(&{get_in(&1, ["check_suite", "id"]), &1["name"]})
  end

  defp timestamp(value) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, datetime, _} -> DateTime.to_unix(datetime, :millisecond)
      _ -> nil
    end
  end

  defp timestamp(_), do: nil

  defp request_fun(opts), do: Keyword.get(opts, :request_fun, &Access.default_request_fun/1)

  defp github_request(token, caller, _opts) do
    %{method: :get, token: token, caller: caller}
  end

  defp request_error(%{status: 401} = response, caller, opts) do
    credential = Map.get(response, :credential, credential_source(opts))
    {:github, :auth, %{status: 401, message: "Bad credentials", caller: caller, credential: credential}}
  end

  defp request_error(response, _caller, _opts), do: Access.github_status_error(response)

  defp credential_source(opts) do
    case Keyword.get(opts, :credential_source, &Config.token_source/0).() do
      :github_app -> "github_app_installation"
      :env -> "github_token"
      :keyring -> "github_keyring"
      _ -> "unknown"
    end
  rescue
    _ -> "unknown"
  catch
    _, _ -> "unknown"
  end
end
