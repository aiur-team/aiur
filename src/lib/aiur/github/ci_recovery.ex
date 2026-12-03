defmodule Aiur.GitHub.CIRecovery do
  alias Aiur.GitHub.{Access, FailureEvidence}
  @moduledoc "Exact-head GitHub operations for bounded CI recovery."

  @spec observe(integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def observe(number, opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts),
         {:ok, body} <-
           Access.github_graphql(
             Keyword.get(opts, :request_fun, &Access.default_request_fun/1),
             token,
             "query($owner:String!,$repo:String!,$number:Int!){repository(owner:$owner,name:$repo){pullRequest(number:$number){headRefOid headRefName baseRefName baseRefOid headRepository{nameWithOwner} isDraft state reviewDecision mergeable autoMergeRequest{enabledAt} mergeQueueEntry{id} reviews(states:APPROVED,last:1){nodes{commit{oid}}}}}}",
             %{owner: owner, repo: repo, number: number},
             caller: Keyword.get(opts, :caller, "ci_recovery")
           ),
         %{} = pr <- get_in(body, ["data", "repository", "pullRequest"]) do
      {:ok, pr}
    else
      {:error, _} = error -> error
      _ -> {:error, :invalid_recovery_observation}
    end
  end

  # Text endpoints such as job logs return a binary body; list endpoints such as commits return a list.
  @spec read(String.t(), keyword()) :: {:ok, map() | list() | binary()} | {:error, term()}
  def read(path, opts), do: request(:get, path, nil, opts)

  @doc "Revalidates rerun progress for a single head without changing the strict write guards."
  @spec poll_rerun(map(), String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def poll_rerun(%{"id" => id, "attempt" => attempt}, head, opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      key = Access.key(:ci_rerun_observation, owner, repo, "#{head}:#{id}:#{attempt}")
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/actions/runs/#{id}"
      fetcher = fn fetch_opts -> fetch_rerun(url, token, fetch_opts[:etag], opts) end

      with {:ok, run, _meta} <- Access.resource_need(key, fetcher, freshness: {:max_age_ms, 60_000}, reason: "pending CI rerun"),
           do: {:ok, run}
    end
  end

  defp fetch_rerun(url, token, etag, opts) do
    request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
    call = %{method: :get, url: url, token: token, caller: "ci_recovery"}
    call = if etag, do: Map.put(call, :etag, etag), else: call

    case request.(call) do
      {:ok, %{status: 200, body: body} = response} when is_map(body) ->
        {:ok, Map.take(body, ~w(head_sha status run_attempt)), Access.header(Map.get(response, :headers, []), "etag")}

      {:ok, %{status: 304}} ->
        {:not_modified, etag}

      {:ok, response} ->
        {:error, Access.github_status_error(response)}

      {:error, _} = error ->
        error
    end
  end

  @spec rerun(integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def rerun(run, opts), do: request(:post, "/actions/runs/#{run}/rerun-failed-jobs", %{}, opts)

  @spec rerun_workflow(integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def rerun_workflow(run, opts), do: request(:post, "/actions/runs/#{run}/rerun", %{}, opts)

  @doc false
  @spec claim_landing_rerun(String.t(), integer(), String.t(), pos_integer(), keyword()) :: {:ok, map()} | {:error, term()}
  defdelegate claim_landing_rerun(issue, pr, head, id, opts), to: Aiur.GitHub.CIRecoveryStore

  @doc "Merges the base into a PR branch for a fresh merge ref, only while its head is still `head`."
  @spec update_branch(integer(), String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def update_branch(number, head, opts), do: request(:put, "/pulls/#{number}/update-branch", %{expected_head_sha: head}, opts)

  @spec jobs(integer(), keyword()) :: {:ok, [map()]} | {:error, term()}
  def jobs(run, opts) when is_integer(run) and run > 0 do
    with {:ok, body} <- read("/actions/runs/#{run}/jobs?per_page=100", opts),
         do: response_jobs(body)
  end

  def jobs(_, _), do: {:error, :invalid_actions_run_id}

  @doc "Reuses historical jobs for a completed attempt. Live CI checks use jobs/2."
  @spec completed_jobs(map(), keyword()) :: {:ok, [map()]} | {:error, term()}
  def completed_jobs(%{"status" => "completed", "id" => id, "head_sha" => head, "run_attempt" => attempt, "updated_at" => updated}, opts)
      when is_integer(id) and id > 0 and is_binary(head) and is_integer(attempt) and attempt > 0 and is_binary(updated) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      key = Access.key(:completed_ci_jobs, owner, repo, "#{id}:#{head}:#{attempt}:#{updated}")
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}/actions/runs/#{id}/attempts/#{attempt}/jobs?per_page=100"
      fetch = fn fetch_opts -> request_completed_jobs(url, token, fetch_opts[:etag], opts) end

      with {:ok, jobs, _meta} <- Access.resource_need(key, fetch, freshness: {:max_age_ms, 120_000}, reason: "completed CI attempt jobs"),
           do: {:ok, jobs}
    end
  end

  def completed_jobs(run, opts), do: jobs(run["id"], opts)

  defp request_completed_jobs(url, token, etag, opts) do
    request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
    call = %{method: :get, url: url, token: token, caller: Keyword.get(opts, :caller, "ci_recovery")}
    call = if etag, do: Map.put(call, :etag, etag), else: call

    case request.(call) do
      {:ok, %{status: 200, body: body} = response} ->
        with {:ok, jobs} <- response_jobs(body) do
          projected = Enum.map(jobs, &Map.take(&1, ~w(id status conclusion completed_at)))
          {:ok, projected, Access.header(Map.get(response, :headers, []), "etag")}
        end

      {:ok, %{status: 304}} ->
        {:not_modified, etag}

      {:ok, response} ->
        {:error, Access.github_status_error(response)}

      {:error, _} = error ->
        error
    end
  end

  defp response_jobs(%{"jobs" => jobs}) when is_list(jobs), do: {:ok, jobs}
  defp response_jobs(_body), do: {:error, :invalid_actions_jobs_response}

  @spec jobs_with_coverage(integer(), keyword()) :: {:ok, [map()], boolean()} | {:error, term()}
  def jobs_with_coverage(run, opts) when is_integer(run) and run > 0, do: job_pages("/actions/runs/#{run}/jobs", opts)
  def jobs_with_coverage(_, _), do: {:error, :invalid_actions_run_id}

  @spec jobs_for_attempt(pos_integer(), pos_integer(), keyword()) :: {:ok, [map()], boolean()} | {:error, term()}
  def jobs_for_attempt(run, attempt, opts) when is_integer(run) and run > 0 and is_integer(attempt) and attempt > 0 do
    job_pages("/actions/runs/#{run}/attempts/#{attempt}/jobs", opts)
  end

  @doc "Checks the named workflow attempt for a confirmed job timeout."
  @spec job_timed_out?(pos_integer(), pos_integer(), keyword()) :: boolean()
  def job_timed_out?(id, attempt, opts) do
    case jobs_for_attempt(id, attempt, opts) do
      {:ok, jobs, true} -> Enum.any?(jobs, &timeout_job?(&1, opts))
      _ -> false
    end
  end

  defp timeout_job?(%{"conclusion" => "timed_out"}, _opts), do: true

  # GitHub also reports jobs that exceed timeout-minutes as cancelled.
  defp timeout_job?(%{"conclusion" => "cancelled", "id" => id}, opts)
       when is_integer(id) and id > 0 do
    case FailureEvidence.annotations(id, opts) do
      {:ok, annotations} -> Enum.any?(annotations, &timeout_annotation?/1)
      {:error, _} -> false
    end
  end

  defp timeout_job?(_job, _opts), do: false

  defp timeout_annotation?(%{"path" => ".github", "annotation_level" => "failure", "message" => message}) when is_binary(message),
    do: String.starts_with?(message, "The job has exceeded the maximum execution time of ")

  defp timeout_annotation?(_annotation), do: false

  defp job_pages(path, opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      url = "#{Access.base_url()}/repos/#{owner}/#{repo}#{path}?per_page=100&page=1"
      read_job_pages(request, token, url, [], 1, nil)
    end
  end

  @spec cancel(integer(), keyword()) :: :ok | {:error, term()}
  def cancel(run, opts) when is_integer(run) and run > 0 do
    case request(:post, "/actions/runs/#{run}/cancel", %{}, opts) do
      {:ok, _} -> :ok
      {:error, _} = error -> error
    end
  end

  def cancel(_, _), do: {:error, :invalid_actions_run_id}

  defp request(method, path, body, opts) do
    with {:ok, {owner, repo}} <- Access.parse_repo(),
         {:ok, token} <- Access.require_token(opts) do
      request = Keyword.get(opts, :request_fun, &Access.default_request_fun/1)
      req = %{method: method, url: "#{Access.base_url()}/repos/#{owner}/#{repo}#{path}", token: token, caller: Keyword.get(opts, :caller, "ci_recovery")}
      req = if method == :get, do: req, else: Map.put(req, :body, body)

      case request.(req) do
        {:ok, %{status: status} = response} when status in [200, 201, 202] -> {:ok, Map.get(response, :body) || %{}}
        {:ok, response} -> {:error, Access.github_status_error(response)}
        {:error, _} = error -> error
      end
    end
  end

  defp read_job_pages(_request, _token, _url, rows, page, _total) when page > 10, do: {:ok, rows, false}

  defp read_job_pages(request, token, url, rows, page, total) do
    response = request.(%{method: :get, url: url, token: token, caller: "ci_recovery"})
    handle_job_page(request, token, rows, page, total, response)
  end

  defp handle_job_page(request, token, rows, page, total, {:ok, %{status: 200, body: %{"jobs" => jobs} = body} = response}) when is_list(jobs) do
    all = rows ++ jobs
    expected = if Map.has_key?(body, "total_count"), do: max(total || 0, body["total_count"]), else: total
    next = Access.parse_next_page_url(Map.get(response, :headers, []))

    cond do
      next == nil -> {:ok, all, is_integer(expected) and length(all) >= expected}
      page == 10 -> {:ok, all, false}
      true -> read_job_pages(request, token, next, all, page + 1, expected)
    end
  end

  defp handle_job_page(_request, _token, _rows, _page, _total, {:ok, response}), do: {:error, Access.github_status_error(response)}
  defp handle_job_page(_request, _token, _rows, _page, _total, {:error, _} = error), do: error
end
