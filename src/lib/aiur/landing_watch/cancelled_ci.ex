defmodule Aiur.LandingWatch.CancelledCI do
  @moduledoc false

  require Logger
  alias Aiur.GitHub.CIRecovery
  alias Aiur.LandingWatch
  alias Aiur.LandingWatch.{Classifier, Journal, LocalRead, MergeGroupJournal, PrRerun, TicketLookup}
  alias Aiur.TicketBranch

  @caller "landing_watch_cancelled_ci"
  @observation_timeout_ms 10 * 60_000

  @spec process(map(), keyword()) :: :continue | :ok | {:error, term()}
  def process(%{state: "OPEN", draft?: false, merge_queue_entry: nil, ci_rollup: rollup} = observation, opts) when rollup in ["ERROR", "FAILURE"] do
    if eligible?(observation, opts), do: inspect_ci(observation, Keyword.put(opts, :caller, @caller)), else: :continue
  end

  def process(_observation, _opts), do: :continue

  defp eligible?(observation, opts) do
    (is_map(observation[:auto_merge_request]) or Classifier.approved_at_head?(observation.raw)) and
      observation[:review_decision] != "CHANGES_REQUESTED" and observation[:mergeable] != "CONFLICTING" and
      TicketLookup.same_repo?(observation) and observation.base == Aiur.Config.base_branch(opts)
  end

  defp inspect_ci(observation, opts) do
    with {:ok, latest} <- latest_run(observation, opts) do
      case latest do
        %{"status" => "completed", "conclusion" => "cancelled"} = run -> recover(observation, run, opts)
        %{"status" => status} when status != "completed" -> :ok
        _ -> :continue
      end
    end
  end

  defp latest_run(observation, opts) do
    path = "/actions/runs?head_sha=#{observation.head}&event=pull_request&per_page=100"

    case LocalRead.run(&CIRecovery.read/2, [path, opts], opts) do
      {:ok, %{"workflow_runs" => runs, "total_count" => count}} when is_list(runs) and count == length(runs) ->
        latest = runs |> Enum.filter(&same_head?(&1, observation)) |> Enum.max_by(&{&1["id"], &1["run_attempt"]}, fn -> nil end)
        {:ok, latest}

      {:ok, _} ->
        {:error, :incomplete_cancelled_ci_runs}

      {:error, _} = error ->
        error
    end
  end

  defp same_head?(%{"name" => "ci", "id" => id, "run_attempt" => attempt, "head_sha" => sha} = run, observation)
       when is_integer(id) and id > 0 and is_integer(attempt) and attempt > 0 do
    sha == observation.head and run["head_branch"] == get_in(observation.rest, ["head", "ref"]) and
      get_in(run, ["head_repository", "full_name"]) == get_in(observation.rest, ["head", "repo", "full_name"])
  end

  defp same_head?(_run, _observation), do: false

  defp recover(observation, %{"id" => id, "run_attempt" => attempt}, opts) do
    key = "#{observation.number}:#{observation.head}"
    run_key = to_string(id)

    with {:ok, state} <- Journal.state(opts) do
      case get_in(state, [key, "cancelled_ci_reruns", run_key]) do
        %{"attempt" => previous} when is_integer(previous) and attempt > previous ->
          alert_cancelled_again(observation, id, opts)

        nil ->
          revalidate_and_rerun(observation, key, id, attempt, opts)

        %{"reserved_at" => reserved_at} when is_integer(reserved_at) ->
          observe_submission(observation, id, reserved_at, opts)

        _ ->
          {:error, :invalid_cancelled_ci_reservation}
      end
    end
  end

  defp observe_submission(observation, id, reserved_at, opts) do
    if PrRerun.now(opts) - reserved_at >= @observation_timeout_ms,
      do: alert(observation, id, "rerun_unconfirmed", "has no replacement attempt ten minutes after recovery was reserved", opts),
      else: :ok
  end

  defp revalidate_and_rerun(observation, key, id, attempt, opts) do
    with {:ok, true} <- eligible_ticket?(observation, opts),
         {:ok, pr} <- LocalRead.run(&CIRecovery.observe/2, [observation.number, opts], opts),
         true <- still_eligible?(pr, observation),
         {:ok, %{"id" => ^id, "run_attempt" => ^attempt, "status" => "completed", "conclusion" => "cancelled"}} <- latest_run(observation, opts),
         true <- CIRecovery.job_timed_out?(id, attempt, opts),
         :ok <- reserve(observation, key, id, attempt, opts) do
      rerun(observation, id, attempt, opts)
    else
      false -> :ok
      {:ok, _changed} -> :ok
      {:error, reason} when reason in [:merge_group_requeue_limit_reached, :cancelled_ci_already_claimed, :interrupted_attempt_already_claimed] -> :ok
      {:error, _} = error -> error
    end
  end

  defp still_eligible?(%{"state" => "OPEN", "isDraft" => false, "mergeQueueEntry" => nil} = pr, observation) do
    pr["headRefOid"] == observation.head and pr["baseRefName"] == observation.base and
      pr["headRefName"] == get_in(observation.rest, ["head", "ref"]) and
      get_in(pr, ["headRepository", "nameWithOwner"]) == get_in(observation.rest, ["head", "repo", "full_name"]) and
      pr["reviewDecision"] != "CHANGES_REQUESTED" and pr["mergeable"] != "CONFLICTING" and
      (is_map(pr["autoMergeRequest"]) or Classifier.approved_at_head?(pr))
  end

  defp still_eligible?(_pr, _observation), do: false

  defp eligible_ticket?(observation, opts) do
    case TicketLookup.fetch(observation, opts) do
      {:ok, _issue, state, false, false} -> {:ok, state in ~w(ci-wait human-review merging)}
      {:ok, _issue, _state, _paused, _held} -> {:ok, false}
      {:error, :pull_request_not_linked_to_ticket_branch} -> {:ok, true}
      {:error, _} = error -> error
    end
  end

  defp reserve(observation, key, id, attempt, opts) do
    Journal.update(opts, fn state ->
      with {:ok, reserved} <- reserve_slot(state, key, to_string(id), attempt, PrRerun.now(opts)),
           :ok <- claim_interrupted(observation, id, opts),
           do: {:ok, reserved}
    end)
  end

  defp reserve_slot(state, key, run_key, attempt, now) do
    entry = Map.get(state, key, %{})
    reruns = Map.get(entry, "cancelled_ci_reruns", %{})

    with false <- Map.has_key?(reruns, run_key),
         {:ok, state, :ok} <- MergeGroupJournal.take_requeue_slot(state, now) do
      reservation = %{"attempt" => attempt, "reserved_at" => now}
      entry = Map.put(entry, "cancelled_ci_reruns", Map.put(reruns, run_key, reservation))
      {:ok, Map.put(state, key, entry)}
    else
      true -> {:error, :cancelled_ci_already_claimed}
      {:error, _} = error -> error
    end
  end

  defp claim_interrupted(observation, id, opts) do
    case ticket(observation) do
      nil ->
        :ok

      issue ->
        with {:ok, _} <- CIRecovery.claim_landing_rerun(issue, observation.number, observation.head, id, opts), do: :ok
    end
  end

  defp rerun(observation, id, attempt, opts) do
    case CIRecovery.rerun_workflow(id, opts) do
      {:ok, _} ->
        Logger.info("landing watcher reran cancelled ci PR ##{observation.number} head=#{observation.head} run=#{id} previous_attempt=#{attempt}")
        :ok

      {:error, reason} ->
        alert(observation, id, "rerun_unconfirmed", "could not be rerun (#{inspect(reason)})", opts)
    end
  end

  defp alert_cancelled_again(observation, id, opts),
    do: alert(observation, id, "interrupted_rerun_exhausted", "was cancelled again after its automatic rerun", opts)

  defp alert(observation, id, reason, details, opts) do
    message = "PR ##{observation.number} ci run #{id} at head #{observation.head} #{details}."
    prefix = if issue = ticket(observation), do: "ticket.#{issue}", else: "system.pr_#{observation.number}"
    LandingWatch.emit_once(observation, "#{reason}-#{id}", "#{prefix}.pr.ci_recovery.#{reason}", message, reason, true, opts)
  end

  defp ticket(observation), do: TicketBranch.ticket_id(get_in(observation.rest, ["head", "ref"]))
end
