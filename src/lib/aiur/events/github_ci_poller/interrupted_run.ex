defmodule Aiur.Events.GithubCIPoller.InterruptedRun do
  @moduledoc false

  alias Aiur.{CI.FailureDigest, Signal}
  alias Aiur.Events.GithubCIPoller.RecoverySafety
  alias Aiur.GitHub.{CIRecovery, CIRecoveryStore}

  @retryable ~w(cancelled failure timed_out)

  @lookup_interval 600

  @spec available_checks([map()], map(), String.t()) :: [map()] | :landing_watch
  def available_checks([], _entry, _head), do: []

  def available_checks(checks, entry, head) do
    claimed = get_in(entry, ["landing_reruns", head]) || []

    case Enum.reject(checks, &(RecoverySafety.run_id(&1.url) in claimed)) do
      [] -> :landing_watch
      available -> available
    end
  end

  @spec attempt(map(), String.t()) :: map() | nil
  def attempt(entry, sha) do
    case get_in(entry, ["interrupted_heads", sha]) do
      %{"runs" => _} = attempt -> attempt
      _ -> get_in(entry, ["heads", sha])
    end
  end

  @spec prepare(map(), map(), map(), keyword(), function()) :: {:ok, keyword()} | :awaiting_workflow_run | {:error, term()}
  def prepare(issue, %{pending_reason: :ci_not_observed, head_sha: sha} = result, entry, opts, observe) do
    now = now(opts)
    previous = get_in(entry, ["interrupted_heads", sha, "lookup_at"])

    if is_integer(previous) and now - previous < @lookup_interval do
      :awaiting_workflow_run
    else
      with {:ok, _} <- update_lookup(issue, result, opts, &Map.put(&1, "lookup_at", now)) do
        {:ok, Keyword.put(opts, :ci_recovery_observation, observe.(result, opts))}
      end
    end
  end

  def prepare(_issue, _result, _entry, opts, _observe), do: {:ok, opts}

  @spec evidence(map(), map(), keyword(), function()) :: {:ok, map()} | {:error, term()}
  def evidence(issue, %{pending_reason: :ci_not_observed, head_sha: sha} = result, opts, _digest) do
    with {:ok, pr} <- Keyword.fetch!(opts, :ci_recovery_observation),
         {:ok, %{"workflow_runs" => runs}} when is_list(runs) <- CIRecovery.read("/actions/runs?head_sha=#{sha}&event=pull_request&per_page=100", opts) do
      matching = Enum.filter(runs, &for_head?(&1, sha, pr))

      with :ok <- track_missing(issue, result, pr, matching, opts) do
        {:ok, %FailureDigest{checks: latest_checks(matching)}}
      end
    else
      {:error, _} = error -> error
      _ -> {:error, :invalid_actions_runs_response}
    end
  end

  def evidence(_issue, %{cancelled_checks: runs}, _opts, _digest) do
    checks =
      for %{"conclusion" => "cancelled", "details_url" => url} = run <- runs, is_binary(url), do: %{id: run["id"], name: run["name"], url: url}

    {:ok, %FailureDigest{checks: checks}}
  end

  def evidence(_issue, %{head_sha: sha}, opts, digest), do: digest.(sha, opts)

  defp track_missing(issue, %{head_sha: sha} = result, %{"headRefOid" => sha, "state" => "OPEN", "isDraft" => false}, runs, opts) do
    now = now(opts)

    with {:ok, entry} <- update_lookup(issue, result, opts, &missing_since(&1, runs, now)) do
      case get_in(entry, ["interrupted_heads", sha]) do
        %{"missing_since" => first} = lookup when now - first >= @lookup_interval ->
          notify_missing(lookup, issue, result, opts)

        _ ->
          :ok
      end
    end
  end

  defp track_missing(_issue, _result, _pr, _runs, _opts), do: :ok

  defp missing_since(lookup, [], now), do: Map.put_new(lookup, "missing_since", now)
  defp missing_since(lookup, _runs, _now), do: Map.delete(lookup, "missing_since")

  defp notify_missing(%{"missing_alerted" => true}, _issue, _result, _opts), do: :ok

  defp notify_missing(_lookup, issue, result, opts) do
    id = issue.identifier || issue.id
    message = "PR ##{result.pr_number} has no matching Actions workflow run for head #{result.head_sha} after ten minutes."
    emitter = Keyword.get(opts, :alert_emitter, &Signal.alert/2)

    with :ok <- emitter.("ticket.#{id}.pr.ci_recovery.workflow_run_missing", issue: issue, central: true, needs_attention: true, message: message, reason: message),
         {:ok, _} <- update_lookup(issue, result, opts, &Map.put(&1, "missing_alerted", true)) do
      :ok
    end
  end

  defp update_lookup(issue, result, opts, update) do
    target = to_string(issue.identifier || issue.id)
    key = ["interrupted_heads", result.head_sha]
    CIRecoveryStore.update(target, result.pr_number, &update_in(Map.put_new(&1, "interrupted_heads", %{}), key, fn lookup -> update.(lookup || %{}) end), opts)
  end

  defp now(opts), do: Keyword.get(opts, :ci_recovery_now, System.system_time(:second))

  defp latest_checks(runs) do
    runs
    |> Enum.group_by(& &1["workflow_id"])
    |> Enum.map(fn {_workflow, runs} -> Enum.max_by(runs, &{&1["id"], &1["run_attempt"]}) end)
    |> Enum.flat_map(fn
      %{"status" => "completed", "conclusion" => conclusion, "html_url" => url} = run when conclusion in @retryable and is_binary(url) ->
        [%{id: run["id"], name: run["name"], url: url}]

      _ ->
        []
    end)
  end

  defp for_head?(%{"head_sha" => sha, "head_branch" => branch, "id" => id, "workflow_id" => workflow} = run, sha, pr)
       when is_binary(branch) and is_integer(id) and is_integer(workflow) do
    branch == pr["headRefName"] and is_binary(get_in(pr, ["headRepository", "nameWithOwner"])) and
      get_in(run, ["head_repository", "full_name"]) == get_in(pr, ["headRepository", "nameWithOwner"])
  end

  defp for_head?(_run, _sha, _pr), do: false

  @spec request(integer(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def request(id, %{pending_reason: reason}, opts) when reason in [:ci_cancelled, :ci_not_observed], do: CIRecovery.rerun_workflow(id, opts)
  def request(id, _result, opts), do: CIRecovery.rerun(id, opts)

  @spec observe(map(), map(), integer(), keyword()) :: :pending | {:attention, String.t(), String.t()}
  def observe(_result, %{"error" => error, "runs" => runs}, _now, _opts), do: {:attention, "rerun_failed", "#{workflows(runs)}: #{error}"}

  def observe(result, %{"runs" => runs, "requested_at" => requested} = attempt, now, opts) do
    cond do
      result.pending_reason == :ci_cancelled and Enum.any?(runs, &cancelled_again?(&1, result, attempt, opts)) ->
        {:attention, "interrupted_rerun_exhausted", "#{workflows(runs)}: cancelled after #{attempt["count"] || 1} automatic rerun"}

      now - requested >= 600 ->
        {:attention, "rerun_stuck", "#{workflows(runs)}: no replacement CI after ten minutes"}

      true ->
        :pending
    end
  end

  defp cancelled_again?(%{"attempt" => previous} = run, result, attempt, opts) do
    case CIRecovery.read("/actions/runs/#{run["id"]}", opts) do
      {:ok, %{"status" => "completed", "conclusion" => conclusion, "run_attempt" => current}}
      when is_integer(current) and current > previous ->
        conclusion == "cancelled" or
          (conclusion == "failure" and Enum.any?(result[:check_runs] || [], &fresh_cancelled_check?(&1, run, attempt)))

      _ ->
        false
    end
  end

  defp fresh_cancelled_check?(%{"id" => id, "conclusion" => "cancelled", "details_url" => url}, run, attempt) do
    RecoverySafety.run_id(url) == run["id"] and id not in attempt["checks"]
  end

  defp fresh_cancelled_check?(_check, _run, _attempt), do: false

  defp workflows(runs), do: Enum.map_join(runs, ", ", &(&1["name"] || "Actions run ##{&1["id"]}"))
end
