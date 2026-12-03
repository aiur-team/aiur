defmodule Aiur.Events.GithubCIPoller.RetryEvidence do
  @moduledoc false
  require Logger

  alias Aiur.CI.FlakePolicy
  alias Aiur.Events.GithubCIPoller.RecoverySafety
  alias Aiur.Events.GithubCIPoller.RetryEvidenceOutbox
  alias Aiur.GitHub.{CIRecovery, CIRecoveryStore}

  @spec persist_attempt(map(), map(), [map()], [term()], integer(), keyword()) :: {:ok, [map()]} | {:error, term()}
  def persist_attempt(issue, result, runs, checks, now, opts) do
    target = to_string(issue.identifier || issue.id)
    bucket = attempt_bucket(result)
    journal = &claim_attempt(&1, result, bucket, runs, checks, now)

    with {:ok, entry} <- CIRecoveryStore.update(target, result.pr_number, journal, opts) do
      claimed = get_in(entry, [bucket, result.head_sha, "runs"])
      {:ok, claimed}
    end
  end

  defp claim_attempt(entry, result, "interrupted_heads", runs, checks, now) do
    landing_runs = get_in(entry, ["landing_reruns", result.head_sha]) || []
    unclaimed = Enum.reject(runs, &(&1["id"] in landing_runs))

    if unclaimed == [] or match?(%{"runs" => [_ | _]}, get_in(entry, ["interrupted_heads", result.head_sha])) do
      {:error, :interrupted_attempt_already_claimed}
    else
      journal_attempt(entry, result, unclaimed, checks, now)
    end
  end

  defp claim_attempt(entry, result, _bucket, runs, checks, now), do: journal_attempt(entry, result, runs, checks, now)

  @spec journal_attempt(map(), map(), [map()], [term()], integer()) :: map()
  def journal_attempt(entry, result, runs, checks, now) do
    bucket = attempt_bucket(result)
    key = [bucket, result.head_sha]
    previous = get_in(entry, key)
    runs = Enum.map(runs, &journal_run(&1, result.ci_failure_digest.checks, bucket))
    attempt = %{"runs" => runs, "checks" => checks, "requested_at" => now, "count" => next_attempt(previous)}
    put_in(Map.put_new(entry, bucket, %{}), key, attempt)
  end

  defp next_attempt(%{"runs" => [_ | _]} = previous), do: (previous["count"] || 1) + 1
  defp next_attempt(_previous), do: 1

  defp journal_run(run, checks, bucket) do
    run = if bucket == "heads", do: Map.delete(run, "name"), else: run
    Map.put(run, "tests", tests_for_run(checks, run["id"]))
  end

  @spec attempt_bucket(map()) :: String.t()
  def attempt_bucket(%{pending_reason: reason}) when reason in [:ci_cancelled, :ci_not_observed], do: "interrupted_heads"
  def attempt_bucket(_result), do: "heads"

  @spec mark_submission_error(map(), map(), term(), [integer()]) :: map()
  def mark_submission_error(entry, result, reason, submitted) do
    update_in(entry, [attempt_bucket(result), result.head_sha], &Map.merge(&1, %{"error" => inspect(reason), "submitted" => submitted}))
  end

  @spec clear_submission_error(map(), String.t()) :: map()
  def clear_submission_error(entry, sha) do
    entry = Map.delete(entry, "hold")

    case get_in(entry, ["heads", sha]) do
      %{"error" => _, "submitted" => [_ | _] = submitted, "runs" => runs} = attempt ->
        put_in(entry, ["heads", sha], attempt |> Map.drop(~w(error submitted)) |> Map.put("runs", Enum.filter(runs, &(&1["id"] in submitted))))

      %{"error" => _} ->
        update_in(entry, ["heads"], &Map.delete(&1, sha))

      _ ->
        entry
    end
  end

  defp tests_for_run(checks, run_id) do
    for %{url: url, name: job, tests: [_ | _] = tests, truncated: false} <- checks,
        RecoverySafety.run_id(url) == run_id,
        %{identity: identity} <- tests,
        uniq: true,
        do: %{"identity" => identity, "job" => job}
  end

  @spec observe(map(), keyword()) :: :ok
  def observe(%{decision: :passed, target: target, pr_number: pr, head_sha: sha}, opts) when is_binary(sha) do
    with {:ok, entry} <- CIRecoveryStore.read(to_string(target), pr, opts),
         %{} = attempt <- get_in(entry, ["heads", sha]) do
      enqueue(sha, attempt, opts)
    else
      _ -> :ok
    end
  end

  def observe(_, _), do: :ok

  @spec enqueue(String.t(), map(), keyword()) :: :ok
  def enqueue(sha, %{"runs" => runs}, opts) do
    for %{"tests" => [_ | _]} = run <- runs do
      case RetryEvidenceOutbox.enqueue(sha, run, opts) do
        :ok -> :ok
        {:error, reason} -> Logger.warning("Could not journal CI retry evidence: #{inspect(reason)}")
      end
    end

    :ok
  end

  @spec deliver(String.t(), map(), keyword()) :: :ok | {:error, term()}
  def deliver(sha, %{"id" => run, "attempt" => attempt} = failed, opts) do
    with {:ok, outcome} <- CIRecovery.read("/actions/runs/#{run}/attempts/#{attempt + 1}", opts) do
      record_run(sha, failed, outcome, opts)
    end
  end

  defp record_run(sha, %{"tests" => [_ | _] = tests, "id" => id} = run, %{"status" => "completed", "id" => id} = outcome, opts) do
    input = "github-actions:#{id}"
    failed = observation(sha, input, id, run["attempt"], "failure")
    passed = observation(outcome["head_sha"], input, id, outcome["run_attempt"], "success")

    if FlakePolicy.suspected?(failed, passed), do: record_successful_jobs(tests, failed, passed, outcome["html_url"], opts), else: :ok
  end

  defp record_run(_sha, _run, _outcome, _opts), do: {:error, :incomplete_retry_attempt}

  defp record_successful_jobs(tests, failed, passed, url, opts) do
    case CIRecovery.jobs_for_attempt(passed["run"], passed["attempt"], opts) do
      {:ok, jobs, _complete} ->
        names = MapSet.new(for %{"name" => name, "conclusion" => "success", "status" => "completed"} <- jobs, do: name)

        tests
        |> Enum.filter(&MapSet.member?(names, &1["job"]))
        |> Enum.uniq_by(& &1["identity"])
        |> Enum.reduce_while(:ok, fn test, :ok -> publish(test["identity"], failed, passed, url, opts) end)

      {:error, _} = error ->
        error
    end
  end

  defp observation(sha, inputs, run, attempt, verdict), do: %{"head" => sha, "inputs" => inputs, "run" => run, "attempt" => attempt, "verdict" => verdict}

  defp publish(identity, failed, passed, url, opts) do
    case Keyword.fetch!(opts, :record_suspected).(identity, failed, passed, url, opts) do
      :ok -> {:cont, :ok}
      {:error, _} = error -> {:halt, error}
    end
  end
end
