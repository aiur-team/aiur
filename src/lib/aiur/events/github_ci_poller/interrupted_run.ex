defmodule Aiur.Events.GithubCIPoller.InterruptedRun do
  @moduledoc false

  alias Aiur.CI.FailureDigest
  alias Aiur.Events.GithubCIPoller.RecoverySafety
  alias Aiur.GitHub.CIRecovery

  @retryable ~w(cancelled failure timed_out)

  @spec recovery_opts(map(), keyword(), function()) :: keyword()
  def recovery_opts(%{pending_reason: :ci_not_observed} = result, opts, observe), do: Keyword.put(opts, :ci_recovery_observation, observe.(result, opts))
  def recovery_opts(_result, opts, _observe), do: opts

  @spec evidence(map(), keyword(), function()) :: {:ok, map()} | {:error, term()}
  def evidence(%{pending_reason: :ci_not_observed, head_sha: sha}, opts, _digest) do
    with {:ok, pr} <- Keyword.fetch!(opts, :ci_recovery_observation),
         {:ok, %{"workflow_runs" => runs}} when is_list(runs) <- CIRecovery.read("/actions/runs?head_sha=#{sha}&event=pull_request&per_page=100", opts) do
      {:ok, %FailureDigest{checks: latest_checks(runs, sha, pr)}}
    else
      {:error, _} = error -> error
      _ -> {:error, :invalid_actions_runs_response}
    end
  end

  def evidence(%{cancelled_checks: runs}, _opts, _digest) do
    checks =
      for %{"conclusion" => "cancelled", "details_url" => url} = run <- runs, is_binary(url), do: %{id: run["id"], name: run["name"], url: url}

    {:ok, %FailureDigest{checks: checks}}
  end

  def evidence(%{head_sha: sha}, opts, digest), do: digest.(sha, opts)

  defp latest_checks(runs, sha, pr) do
    runs
    |> Enum.filter(&for_head?(&1, sha, pr))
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
