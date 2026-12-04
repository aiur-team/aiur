defmodule Aiur.Events.GithubCIPoller do
  @moduledoc """
  Polls GitHub CI state for the current head of canonical Aiur pull requests.

  GitHub publishes modern check runs and legacy commit statuses through
  separate APIs. This module reads both for each current PR head, classifies the
  aggregate conservatively, and leaves label changes plus event publication to
  the orchestrator.
  """

  require Logger

  alias Aiur.Events.GithubCIPoller.{ApprovalCarry, BaseRepair, CurrentPullRequestRecheck, Evaluation, LintFailure, Recovery, RetryEvidence, RetryEvidenceOutbox, UnavailableCI}
  alias Aiur.GitHub.{Access, CiReadiness, Client}
  alias Aiur.Stacking.StackBaseEvidence

  @type target :: String.t() | integer()
  @type decision :: :pending | :passed | :failed

  @default_max_concurrency 4
  @default_target_timeout 60_000

  @spec observe_retry_pass(map(), keyword()) :: :ok
  defdelegate observe_retry_pass(result, opts), to: RetryEvidence, as: :observe

  @spec schedule_retry_evidence(keyword(), function()) :: :ok
  def schedule_retry_evidence(opts, recorder), do: RetryEvidenceOutbox.schedule(Keyword.put(opts, :record_suspected, recorder))

  @spec recover_failure(map(), map(), keyword()) :: map()
  defdelegate recover_failure(issue, result, opts), to: Recovery, as: :recover
  @doc "Keeps an early failure for a ticket waiting on CI or an Aiur PR with red lint."
  @spec settle_early_failure(map(), boolean()) :: map()
  def settle_early_failure(result, true = _waiting_on_ci), do: result
  def settle_early_failure(result, false), do: if(pr_lint_failed?(result), do: result, else: Evaluation.await_remaining_checks(result))

  @doc false
  @spec recover_lint_failure(map(), map(), keyword()) :: map()
  defdelegate recover_lint_failure(issue, result, opts), to: LintFailure

  @doc false
  @spec pr_lint_failed?(map()) :: boolean()
  defdelegate pr_lint_failed?(result), to: LintFailure

  @spec complete_recovery(map(), map(), term(), keyword()) :: map()
  defdelegate complete_recovery(issue, result, recovered, opts), to: Recovery, as: :complete
  @spec record_failure(map(), map(), keyword()) :: :ok | {:error, term()}
  defdelegate record_failure(issue, result, opts), to: Recovery
  @spec record_pass(map(), map(), keyword()) :: :ok | {:error, term()}
  defdelegate record_pass(issue, result, opts), to: Recovery
  @spec attention_hold?(map() | nil) :: boolean()
  defdelegate attention_hold?(result), to: Recovery
  @spec classify_approval_carry(String.t(), String.t(), integer(), keyword()) :: ApprovalCarry.verdict()
  defdelegate classify_approval_carry(approved_head, head, pr_number, opts), to: ApprovalCarry, as: :classify
  @spec stale_base?(map(), [map()], keyword()) :: boolean()
  defdelegate stale_base?(observation, failures, opts), to: __MODULE__.StaleBase, as: :proven?

  @spec classify_contribution(String.t(), String.t(), integer(), keyword()) :: :identical | {:changed, map()}
  defdelegate classify_contribution(approved_head, head, pr_number, opts), to: ApprovalCarry

  @spec poll([target()], keyword()) :: {:ok, %{results: [map()], errors: [{String.t(), term()}]}}
  def poll(targets, opts \\ []) when is_list(targets) do
    targets = normalize_targets(targets)

    required_check_fetcher = Keyword.get(opts, :required_check_fetcher, &CiReadiness.fetch_required_checks/1)
    required_checks = if targets == [], do: {:ok, []}, else: required_check_fetcher.(opts)
    opts = Keyword.put(opts, :required_checks, required_checks)
    opts = Keyword.put_new(opts, :max_concurrency, @default_max_concurrency)
    opts = prefetch_open_pull_requests(targets, opts)

    results =
      targets
      |> target_task_results(opts)
      |> Enum.zip(targets)
      |> Enum.map(fn
        {{:ok, result}, _target} -> result
        {{:exit, reason}, target} -> poll_error(target, {:target, {:exit, reason}})
      end)
      |> recheck_current_pull_requests(opts)

    errors =
      results
      |> Enum.flat_map(fn
        %{target: target, error: error} -> [{target, error}]
        _ -> []
      end)

    {:ok, %{results: results, errors: errors}}
  end

  defp target_task_results(targets, opts) do
    run_target = &poll_target(&1, opts)

    task_opts = [
      max_concurrency: Keyword.fetch!(opts, :max_concurrency),
      timeout: Keyword.get(opts, :timeout, @default_target_timeout),
      on_timeout: :kill_task
    ]

    case Process.whereis(Aiur.TaskSupervisor) do
      pid when is_pid(pid) ->
        pid
        |> Task.Supervisor.async_stream_nolink(targets, run_target, task_opts)
        |> Enum.to_list()

      nil ->
        previous_trap_exit = Process.flag(:trap_exit, true)

        try do
          targets
          |> Task.async_stream(run_target, task_opts)
          |> Enum.to_list()
        after
          Process.flag(:trap_exit, previous_trap_exit)
        end
    end
  end

  @doc false
  @spec evaluate_for_test([map()], map()) :: %{
          decision: decision(),
          failures: [map()],
          check_runs: [map()]
        }
  def evaluate_for_test(check_runs, commit_status) when is_list(check_runs) and is_map(commit_status) do
    Evaluation.evaluate(check_runs, commit_status)
  end

  defp poll_target(target, opts) do
    timeout = Keyword.get(opts, :timeout, @default_target_timeout)
    opts = Keyword.put(opts, :target_deadline_ms, System.monotonic_time(:millisecond) + timeout)

    case ci_batch_value(opts, target) do
      {:ok, batch} -> poll_batched_target(target, batch, opts)
      :missing -> poll_target_from_rest(target, opts)
    end
  end

  defp poll_target_from_rest(target, opts) do
    result =
      case prefetched_open_pull_request(target, opts) do
        {:ok, pull_request} ->
          {:ok, pull_request}

        :missing ->
          Access.with_transient_retry(
            fn -> Client.fetch_open_pull_request_for_branch(target, opts) end,
            Access.transient_retry_opts(opts)
          )
      end

    case result do
      {:ok, nil} ->
        # A newly finalized PR can take a short time to appear in GitHub's
        # branch-filtered listing. Fail closed so the tracker does not stay
        # human-review-ready before its current head can be evaluated.
        %{target: target, decision: :pending, pending_reason: :open_pr_not_yet_visible}

      {:ok, pr} when is_map(pr) ->
        poll_open_pull_request(target, pr, opts)

      {:error, reason} ->
        poll_error(target, {:pr_lookup, reason})
    end
  end

  defp poll_batched_target(target, %{delivered: true} = delivered, _opts) do
    # A target the CI poll batch displaced because a webhook check-run delivery
    # answered it since the last read (#2310). The delivery skipped the read the
    # batch would have paid for; this result carries no verdict and the
    # lifecycle treats it as inert (`delivered: true`), because a CI verdict is
    # never answered from a held body at any age (R10). The real verdict comes
    # from the next non-displaced read, which `PollSnapshots`'s delivery-fresh
    # window bounds — once the snapshot ages out, the poll fetches again.
    %{
      target: target,
      delivered: true,
      head_sha: Map.get(delivered, :head_sha),
      pr_number: Map.get(delivered, :pr_number)
    }
  end

  defp poll_batched_target(target, %{pull_request: nil}, _opts) do
    %{target: target, decision: :pending, pending_reason: :open_pr_not_yet_visible}
  end

  defp poll_batched_target(target, %{pull_request: pr, check_runs: check_runs, commit_status: commit_status}, opts)
       when is_map(pr) and is_list(check_runs) and is_map(commit_status) do
    case positive_integer(Map.get(pr, "number")) do
      {:ok, pr_number} ->
        poll_valid_batched_pr(target, pr, pr_number, check_runs, commit_status, opts)

      {:error, reason} ->
        poll_error(target, reason)
    end
  end

  defp poll_batched_target(target, _batch, _opts), do: poll_error(target, :invalid_ci_poll_batch)

  defp poll_open_batched_target(target, pr, pr_number, check_runs, commit_status, opts) do
    case head_sha(pr) do
      {:ok, head_sha} ->
        expected_base = StackBaseEvidence.expected_base(target, pr, opts)

        case BaseRepair.ensure_pull_request_base(target, pr, head_sha, expected_base, opts) do
          {:ok, :unchanged} ->
            Evaluation.evaluate(check_runs, commit_status)
            |> Evaluation.ignore_stale_failures(check_runs, commit_status, pr)
            |> Evaluation.enforce_required_checks(check_runs, commit_status, pr, opts)
            |> Evaluation.fail_fast(pr, opts)
            |> Evaluation.enforce_base_repair_invalidation(target, head_sha, check_runs, commit_status, opts)
            |> Map.merge(%{
              target: target,
              pr_number: pr_number,
              head_sha: head_sha,
              base_sha: get_in(pr, ["base", "sha"]),
              ready_at_ms: Map.get(pr, "ready_at_ms"),
              pr_body: Map.get(pr, "body"),
              repository: get_in(pr, ["base", "repo", "full_name"]),
              reviewed_head?: Map.get(pr, "reviewed_head?")
            })
            |> Map.merge(Evaluation.merge_queue_observation(pr))
            |> UnavailableCI.settle(opts)
            |> log_classification()

          {:ok, {:unchanged, recovered_invalidation}} ->
            Evaluation.evaluate(check_runs, commit_status)
            |> Evaluation.ignore_stale_failures(check_runs, commit_status, pr)
            |> Evaluation.enforce_required_checks(check_runs, commit_status, pr, opts)
            |> Evaluation.fail_fast(pr, opts)
            |> Evaluation.enforce_base_repair_invalidation(target, head_sha, check_runs, commit_status, opts)
            |> Map.merge(%{
              target: target,
              pr_number: pr_number,
              head_sha: head_sha,
              base_sha: get_in(pr, ["base", "sha"]),
              ready_at_ms: Map.get(pr, "ready_at_ms"),
              pr_body: Map.get(pr, "body"),
              repository: get_in(pr, ["base", "repo", "full_name"]),
              reviewed_head?: Map.get(pr, "reviewed_head?"),
              base_repair_invalidation: recovered_invalidation
            })
            |> Map.merge(Evaluation.merge_queue_observation(pr))
            |> UnavailableCI.settle(opts)
            |> log_classification()

          {:ok, {:repaired, invalidation}} ->
            BaseRepair.base_branch_repaired(target, pr_number, invalidation, expected_base)

          {:error, reason, invalidation} ->
            BaseRepair.base_branch_failure(target, pr_number, head_sha, expected_base, reason, invalidation)
        end

      {:error, reason} ->
        poll_error(target, reason)
    end
  end

  defp poll_valid_batched_pr(target, pr, pr_number, check_runs, commit_status, opts) do
    if terminal_pull_request?(pr) do
      %{
        target: target,
        decision: :pending,
        pending_reason: terminal_pr_pending_reason(pr),
        pr_number: pr_number,
        pull_request: pr
      }
    else
      poll_open_batched_target(target, pr, pr_number, check_runs, commit_status, opts)
    end
  end

  defp terminal_pull_request?(%{"state" => state}), do: state in ["merged", "closed"]
  defp terminal_pull_request?(_pull_request), do: false

  defp terminal_pr_pending_reason(%{"state" => "merged"}), do: :pr_merged
  defp terminal_pr_pending_reason(_pull_request), do: :pr_closed_unmerged

  defp ci_batch_value(opts, target) do
    with %{} = batch <- Keyword.get(opts, :ci_batch),
         {:ok, value} <- Map.fetch(batch, target) do
      {:ok, value}
    else
      _ -> :missing
    end
  end

  defp prefetch_open_pull_requests(targets, opts) do
    missing = Enum.reject(targets, &match?({:ok, _batch}, ci_batch_value(opts, &1)))

    if missing == [] do
      opts
    else
      case Client.fetch_open_pull_requests_for_branches(missing, opts) do
        {:ok, pull_requests} -> Keyword.put(opts, :open_pull_requests_by_target, pull_requests)
        {:error, _reason} -> opts
      end
    end
  end

  defp prefetched_open_pull_request(target, opts) do
    case Keyword.get(opts, :open_pull_requests_by_target, %{}) do
      pull_requests when is_map(pull_requests) ->
        case Map.fetch(pull_requests, to_string(target)) do
          {:ok, pull_request} -> {:ok, pull_request}
          :error -> :missing
        end

      _other ->
        :missing
    end
  end

  defp poll_open_pull_request(target, pr, opts) do
    with {:ok, pr_number} <- positive_integer(Map.get(pr, "number")),
         {:ok, head_sha} <- head_sha(pr) do
      expected_base = StackBaseEvidence.expected_base(target, pr, opts)

      case BaseRepair.ensure_pull_request_base(target, pr, head_sha, expected_base, opts) do
        {:ok, :unchanged} ->
          poll_open_pull_request_ci(target, pr_number, head_sha, opts)

        {:ok, {:unchanged, recovered_invalidation}} ->
          opts = BaseRepair.put_base_repair_invalidation(opts, target, recovered_invalidation)

          poll_open_pull_request_ci(target, pr_number, head_sha, opts)

        {:ok, {:repaired, invalidation}} ->
          BaseRepair.base_branch_repaired(target, pr_number, invalidation, expected_base)

        {:error, reason, invalidation} ->
          BaseRepair.base_branch_failure(target, pr_number, head_sha, expected_base, reason, invalidation)
      end
    else
      {:error, reason} -> poll_error(target, reason)
    end
  end

  defp poll_open_pull_request_ci(target, pr_number, head_sha, opts) do
    case Client.fetch_commit_ci_status(head_sha, opts) do
      {:ok, %{check_runs: check_runs, commit_status: commit_status}} ->
        poll_current_head_result(target, pr_number, head_sha, check_runs, commit_status, opts)

      {:error, reason} ->
        poll_error(target, reason)
    end
  end

  defp poll_current_head_result(target, pr_number, observed_head_sha, check_runs, commit_status, opts) do
    {:current_pr_recheck, target, pr_number, observed_head_sha, check_runs, commit_status, opts}
  end

  # All target tasks have now finished reading checks for their observed heads.
  # Re-read the repo listing once in the parent process, then compare each
  # target against that same fresh snapshot. Running one strict lookup per task
  # made identical repository listings race independently because cycle-fetch
  # memoization is process-local.
  defp recheck_current_pull_requests(results, opts) do
    complete = fn target, pr_number, current_pr, observed_head_sha, check_runs, commit_status, target_opts ->
      poll_current_pull_request_result(target, pr_number, current_pr, observed_head_sha, check_runs, commit_status, target_opts)
    end

    results = reset_recheck_deadlines(results, opts)
    CurrentPullRequestRecheck.resolve(results, opts, complete, &poll_error/2)
  end

  defp reset_recheck_deadlines(results, opts) do
    timeout = Keyword.get(opts, :timeout, @default_target_timeout)

    Enum.map(results, fn
      {:current_pr_recheck, target, pr_number, observed_head_sha, check_runs, commit_status, target_opts} ->
        target_opts = Keyword.put(target_opts, :target_deadline_ms, System.monotonic_time(:millisecond) + timeout)
        {:current_pr_recheck, target, pr_number, observed_head_sha, check_runs, commit_status, target_opts}

      result ->
        result
    end)
  end

  defp poll_current_pull_request_result(
         target,
         pr_number,
         current_pr,
         observed_head_sha,
         check_runs,
         commit_status,
         opts
       ) do
    expected_base = StackBaseEvidence.expected_base(target, current_pr, opts)

    case head_sha(current_pr) do
      {:ok, current_head_sha} ->
        case BaseRepair.ensure_pull_request_base(target, current_pr, current_head_sha, expected_base, opts) do
          {:ok, :unchanged} ->
            current_head_result(target, pr_number, current_pr, observed_head_sha, check_runs, commit_status, opts)

          {:ok, {:unchanged, recovered_invalidation}} ->
            opts = BaseRepair.put_base_repair_invalidation(opts, target, recovered_invalidation)

            target
            |> current_head_result(
              pr_number,
              current_pr,
              observed_head_sha,
              check_runs,
              commit_status,
              opts
            )

          {:ok, {:repaired, invalidation}} ->
            BaseRepair.base_branch_repaired(target, pr_number, invalidation, expected_base)

          {:error, reason, invalidation} ->
            BaseRepair.base_branch_failure(
              target,
              pr_number,
              current_head_sha,
              expected_base,
              reason,
              invalidation
            )
        end

      {:error, reason} ->
        poll_error(target, reason)
    end
  end

  defp current_head_result(target, pr_number, current_pr, observed_head_sha, check_runs, commit_status, opts) do
    case head_sha(current_pr) do
      {:ok, ^observed_head_sha} ->
        Evaluation.evaluate(check_runs, commit_status)
        |> Evaluation.enforce_required_checks(check_runs, commit_status, current_pr, opts)
        |> Evaluation.fail_fast(current_pr, opts)
        |> Evaluation.enforce_base_repair_invalidation(target, observed_head_sha, check_runs, commit_status, opts)
        |> Map.merge(%{
          target: target,
          pr_number: pr_number,
          head_sha: observed_head_sha,
          base_sha: get_in(current_pr, ["base", "sha"]),
          draft?: Evaluation.pr_draft?(current_pr),
          review_decision: Map.get(current_pr, "review_decision"),
          mergeable: normalize_mergeable(Map.get(current_pr, "mergeable"))
        })
        |> Map.put(:ready_at_ms, Map.get(current_pr, "ready_at_ms"))
        |> Map.put(:pr_body, Map.get(current_pr, "body"))
        |> Map.put(:reviewed_head?, Map.get(current_pr, "reviewed_head?"))
        |> Map.merge(Evaluation.merge_queue_observation(current_pr))
        |> UnavailableCI.settle(opts)
        |> log_classification()

      {:ok, current_head_sha} ->
        %{
          target: target,
          pr_number: pr_number,
          head_sha: current_head_sha,
          decision: :pending,
          pending_reason: :head_changed
        }

      {:error, reason} ->
        poll_error(target, reason)
    end
  end

  defp normalize_mergeable(true), do: "MERGEABLE"
  defp normalize_mergeable(false), do: "CONFLICTING"
  defp normalize_mergeable(value), do: value

  defp log_classification(result) do
    Logger.debug(fn ->
      "GithubCIPoller classified: issue=#{result.target} pr=#{result.pr_number} " <>
        "head=#{result.head_sha} decision=#{result.decision} " <>
        "pending_reason=#{inspect(Map.get(result, :pending_reason))} " <>
        "failure_count=#{length(Map.get(result, :failures, []))}"
    end)

    result
  end

  defp normalize_targets(targets) do
    targets
    |> Enum.map(&to_string/1)
    |> Enum.map(&String.trim/1)
    |> Enum.reject(&(&1 == ""))
    |> Enum.uniq()
  end

  defp positive_integer(value) when is_integer(value) and value > 0, do: {:ok, value}

  defp positive_integer(value) when is_binary(value) do
    case Integer.parse(value) do
      {number, ""} when number > 0 -> {:ok, number}
      _ -> {:error, :invalid_pr_number}
    end
  end

  defp positive_integer(_value), do: {:error, :invalid_pr_number}

  defp head_sha(%{"head" => %{"sha" => sha}}) when is_binary(sha) and sha != "", do: {:ok, sha}
  defp head_sha(_pr), do: {:error, :head_sha_missing}

  defp poll_error(target, reason) do
    Logger.warning("GithubCIPoller failed: issue=#{target} reason=#{inspect(reason)}")
    %{target: target, decision: :pending, pending_reason: :ci_lookup_unavailable, error: reason}
  end
end
