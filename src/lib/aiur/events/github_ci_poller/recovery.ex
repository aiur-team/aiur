defmodule Aiur.Events.GithubCIPoller.Recovery do
  @moduledoc "Bounded exact-head reruns and CI/rework escalation."
  require Logger
  alias Aiur.{AlertFeed, Config, Signal}
  alias Aiur.CI.{FailureDigest, FlakePolicy, TransientNetworkFailure}
  alias Aiur.Events.GithubCIPoller.{ApprovedLandingFailure, BaseCause, Evaluation, FailureObservation, InterruptedRun, RepoWideFailure, RetryEvidence, StaleBase}
  alias Aiur.Events.GithubCIPoller.RecoverySafety, as: Safety
  alias Aiur.GitHub.CIRecovery
  alias Aiur.GitHub.CIRecoveryStore, as: Store

  @base_unknown_s 3600
  @spec attention_hold?(map() | nil) :: boolean()
  def attention_hold?(%{pending_reason: :ci_cancelled}), do: true
  def attention_hold?(%{recovery: reason}) when is_binary(reason), do: true
  def attention_hold?(_), do: false

  @spec complete(map(), map(), term(), keyword()) :: map()
  def complete(_issue, _result, recovered, opts) when is_map(recovered), do: Map.merge(recovered, %{ci_recovery_checked: true, ci_recovery_opts: opts})
  def complete(issue, result, error, opts), do: issue |> attention(result, "worker_failed", error, opts) |> base_gate(issue, %{}, opts)

  @spec recover(map(), map(), keyword()) :: map()
  def recover(_issue, %{pending_reason: :ci_cancelled, merge_queue_entry: entry} = result, _opts) when is_map(entry),
    do: result

  def recover(_issue, %{pending_reason: :required_checks_unavailable} = result, _opts), do: result

  def recover(issue, %{pending_reason: reason, pr_number: number, head_sha: sha} = result, opts)
      when reason in [:ci_cancelled, :ci_not_observed] and is_integer(number) and is_binary(sha) do
    if Keyword.get_lazy(opts, :ci_recovery_enabled, &Config.ci_recovery_enabled?/0), do: recover_interrupted(issue, result, number, sha, opts), else: result
  end

  def recover(issue, %{pr_number: number, head_sha: sha} = result, opts) when is_integer(number) and is_binary(sha) do
    target = to_string(issue.identifier || issue.id)

    case Store.read(target, number, opts) do
      {:ok, entry} ->
        result |> FailureObservation.route(entry, &recover_current(issue, &1, entry, opts)) |> base_gate(issue, entry, opts)

      {:error, reason} ->
        issue |> attention(result, "evidence_unavailable", reason, opts) |> base_gate(issue, %{}, opts)
    end
  end

  def recover(_issue, result, _opts), do: result

  defp recover_interrupted(issue, result, number, sha, opts) do
    case Store.read(to_string(issue.identifier || issue.id), number, opts) do
      {:ok, entry} -> recover_interrupted_attempt(issue, result, entry, sha, opts)
      {:error, reason} -> attention(issue, result, "evidence_unavailable", reason, opts)
    end
  end

  defp recover_interrupted_attempt(issue, result, entry, sha, opts) do
    case {entry["hold"], InterruptedRun.attempt(entry, sha)} do
      {%{"sha" => ^sha, "reason" => reason} = hold, _} when reason in ["interrupted_rerun_exhausted", "rerun_stuck", "rerun_failed"] ->
        hold_result(result, hold)

      {_, %{"runs" => _} = attempt} ->
        case InterruptedRun.observe(result, attempt, now(opts), opts) do
          {:attention, kind, reason} -> attention(issue, result, kind, reason, opts)
          :pending -> held(result, "rerun_pending")
        end

      {_, _} ->
        recover_interrupted_entry(issue, result, entry, opts)
    end
  end

  defp recover_interrupted_entry(issue, %{head_sha: sha} = result, entry, opts) do
    case entry do
      %{"hold" => %{"sha" => ^sha, "failed" => false} = hold} ->
        if hold["mode"] == "transient" and now(opts) >= hold["retry_at"],
          do: start_interrupted(issue, result, entry, Keyword.put(opts, :ci_recovery_retried, true)),
          else: hold_result(result, hold)

      %{"limit_hold" => %{"sha" => ^sha, "retry_at" => retry_at}} ->
        if now(opts) < retry_at, do: held(result, "rerun_limit"), else: start_interrupted(issue, result, entry, opts)

      _ ->
        start_interrupted(issue, result, entry, opts)
    end
  end

  defp start_interrupted(issue, result, entry, opts) do
    with {:ok, opts} <- InterruptedRun.prepare(issue, result, entry, opts, &observation/2),
         {:ok, digest} <- InterruptedRun.evidence(issue, result, opts, &digest/2),
         [_ | _] = checks <- InterruptedRun.available_checks(Safety.rerun_checks(result, digest, entry), entry, result.head_sha),
         {:ok, pr} <- observation(result, opts) do
      choose_recovery(issue, Map.merge(result, %{ci_failure_digest: %{digest | checks: checks}, failures: checks}), entry, pr, opts)
    else
      {:error, reason} -> attention(issue, result, "evidence_unavailable", reason, opts, "transient")
      wait when wait == :awaiting_workflow_run or (wait == [] and result.pending_reason == :ci_not_observed) -> held(result, "awaiting_workflow_run")
      :landing_watch -> held(result, "approved_landing_pr")
      [] -> attention(issue, result, "rerun_skipped", "cancelled_run", opts)
      :rerun_needs_finished_run -> result
    end
  end

  defp recover_current(issue, %{head_sha: sha} = result, entry, opts) do
    cond do
      StaleBase.hold_for_watcher?(result, opts) -> held(result, "approved_stale_base")
      not unconfirmed_approved_failure?(result) -> recover_entry(issue, result, entry, opts)
      entry["landing_hold"] == sha -> approved_landing_failure(issue, result, opts)
      failed_hold?(entry, sha) -> recover_entry(issue, result, entry, opts)
      true -> refresh_approved_landing(issue, result, entry, opts)
    end
  end

  defp failed_hold?(entry, sha), do: match?(%{"hold" => %{"sha" => ^sha, "failed" => true}}, entry)

  defp unconfirmed_approved_failure?(%{head_sha: sha} = result) do
    result[:decision] == :failed and result[:review_decision] == "APPROVED" and result[:approved_review_head_sha] in [nil, sha]
  end

  defp refresh_approved_landing(issue, %{pr_number: number} = result, entry, opts) do
    case Keyword.get(opts, :ci_recovery_observation) || CIRecovery.observe(number, opts) do
      {:ok, pr} -> classify_landing_pr(issue, result, entry, pr, opts)
      {:error, reason} -> attention(issue, result, "observation_unavailable", reason, opts, "landing")
    end
  end

  defp classify_landing_pr(issue, result, entry, pr, opts) do
    case ApprovedLandingFailure.landing_state(result, pr) do
      :landing ->
        approved_landing_failure(issue, result, opts)

      :not_landing ->
        result = Map.put(result, :approved_landing_live_not_landing?, true)
        recover_entry(issue, result, entry, Keyword.put(opts, :ci_recovery_observation, {:ok, pr}))

      :changed_head ->
        held(result, "head_changed")

      :unknown ->
        attention(issue, result, "observation_unavailable", "landing_state_unknown", opts, "landing")
    end
  end

  defp approved_landing_failure(issue, result, opts) do
    case ApprovedLandingFailure.route_or_hold(issue, result, opts) do
      {:routed, routed} -> routed
      {:hold, cause} -> hold_landing(issue, result, opts, cause)
      {:attention, kind, reason, :default} -> attention(issue, result, Atom.to_string(kind), reason, opts)
      {:attention, kind, reason, :landing} -> attention(issue, result, Atom.to_string(kind), reason, opts, "landing")
    end
  end

  defp hold_landing(issue, result, opts, cause) do
    case update(issue, result, &(&1 |> Map.put("landing_hold", result.head_sha) |> Map.put("landing_hold_cause", Atom.to_string(cause)) |> Map.delete("hold")), opts) do
      {:ok, _entry} -> :ok
      {:error, error} -> Logger.warning("CI recovery journal unavailable: #{inspect(error)}")
    end

    held(result, "approved_landing_pr")
  end

  # Recheck a red head despite an earlier hold so known flakes get one rerun (#5133).
  defp recover_entry(issue, %{head_sha: sha} = result, %{"hold" => %{"sha" => sha} = hold} = entry, opts) do
    if revoked_landing_hold?(hold, result) do
      clear_landing_hold(issue, result, opts)
    else
      recover_held_entry(issue, result, entry, hold, sha, opts)
    end
  end

  defp recover_entry(issue, %{head_sha: sha} = result, %{"limit_hold" => %{"sha" => held_sha, "retry_at" => retry_at}}, opts) do
    if sha == held_sha and now(opts) < retry_at do
      held(result, "rerun_limit")
    else
      case update(issue, result, &Map.delete(&1, "limit_hold"), opts) do
        {:ok, updated} -> recover_entry(issue, result, updated, opts)
        {:error, reason} -> attention(issue, result, "evidence_unavailable", reason, opts)
      end
    end
  end

  defp recover_entry(issue, result, entry, opts) do
    cond do
      not Keyword.get_lazy(opts, :ci_recovery_enabled, &Config.ci_recovery_enabled?/0) ->
        result

      entry["cycles"] >= 3 ->
        attention(issue, result, "loop", "#{entry["cycles"]} failed CI/rework cycles", opts)

      true ->
        case digest(result.head_sha, opts) do
          {:ok, digest} -> recover_failure(issue, Map.put(result, :ci_failure_digest, digest), entry, opts)
          {:error, reason} -> attention(issue, result, "evidence_unavailable", reason, opts, "transient")
        end
    end
  end

  defp recover_held_entry(issue, result, entry, hold, sha, opts) do
    cond do
      result[:decision] == :failed and not failed_hold?(entry, sha) ->
        recover_entry(issue, result, Map.delete(entry, "hold"), opts)

      hold["mode"] == "transient" and now(opts) >= hold["retry_at"] ->
        retry_transient(issue, result, opts)

      true ->
        hold_result(result, hold)
    end
  end

  defp revoked_landing_hold?(hold, result),
    do: hold["mode"] == "landing" and result[:review_decision] != "APPROVED"

  defp clear_landing_hold(issue, result, opts) do
    case update(issue, result, &Map.delete(&1, "hold"), opts) do
      {:ok, updated} -> recover_entry(issue, result, updated, opts)
      {:error, reason} -> attention(issue, result, "evidence_unavailable", reason, opts)
    end
  end

  defp digest(sha, opts), do: Keyword.get(opts, :ci_failure_digest, &FailureDigest.build/2).(sha, opts)
  defp observation(result, opts), do: if(result[:checks_incomplete], do: :rerun_needs_finished_run, else: Keyword.get(opts, :ci_recovery_observation) || CIRecovery.observe(result.pr_number, opts))

  defp recover_failure(issue, result, entry, opts) do
    if ApprovedLandingFailure.all_infrastructure_failures?(result) or get_in(entry, ["heads", result.head_sha]) != nil or
         retryable?(result, opts) do
      case observation(result, opts) do
        :rerun_needs_finished_run -> Evaluation.await_remaining_checks(result)
        {:ok, pr} -> choose_recovery(issue, result, entry, pr, opts)
        {:error, reason} -> attention(issue, result, "observation_unavailable", reason, opts, "transient")
      end
    else
      result
    end
  end

  defp choose_recovery(issue, result, entry, pr, opts) do
    case Safety.recovery_gate(result, pr, entry) do
      {:held, reason} -> held(result, reason)
      {:skipped, reason} -> attention(issue, result, "rerun_skipped", reason, opts)
      :ready -> rerun(issue, result, entry, opts)
    end
  end

  defp retryable?(%{ci_failure_digest: %{flake_only: true}}, _opts), do: true
  defp retryable?(%{ci_failure_digest: %{test_only: true, tests: [_ | _]}}, _opts), do: true

  defp retryable?(%{ci_failure_digest: %{checks: checks}, failures: failures}, opts) do
    Enum.any?(checks, &match?(%{tests: [_ | _]}, &1)) or Safety.actions_failure?(failures, checks) or network_failure?(checks, opts)
  end

  defp retryable?(_, _opts), do: false

  defp network_failure?(checks, opts) do
    Enum.any?(checks, fn
      %{id: id, url: url} when is_integer(id) -> TransientNetworkFailure.run_has_network_only_failed_jobs?(url, opts)
      _ -> false
    end)
  end

  defp rerun(issue, result, entry, opts) do
    case get_in(entry, [RetryEvidence.attempt_bucket(result), result.head_sha]) do
      %{"error" => error} -> attention(issue, result, "rerun_failed", error, opts)
      %{"runs" => runs} = attempt -> observe_rerun(issue, result, runs, attempt, opts)
      _ -> start_rerun(issue, result, entry, opts)
    end
  end

  defp start_rerun(issue, result, entry, opts) do
    checks = Safety.rerun_checks(result, result.ci_failure_digest, entry)
    actions_checks = Safety.actions_checks(checks)

    cond do
      checks == [] and result.ci_failure_digest.checks != [] -> attention(issue, result, "rerun_skipped", "cancelled_run", opts)
      actions_checks == [] and checks != [] -> attention(issue, result, "rerun_skipped", "no_retryable_actions_run", opts)
      true -> start_actions_reruns(issue, result, actions_checks, opts)
    end
  end

  defp start_actions_reruns(issue, result, checks, opts) do
    digest = %{result.ci_failure_digest | checks: checks}
    result = %{result | ci_failure_digest: digest}

    case Safety.failing_runs(checks, result.head_sha, opts) do
      {:ok, runs} -> prepare_reruns(issue, result, runs, opts)
      {:error, reason} -> rerun_error(issue, result, "rerun_unavailable", reason, opts)
    end
  end

  defp prepare_reruns(issue, result, runs, opts) do
    if runs == [] do
      result
    else
      reserve_and_request(issue, result, runs, opts)
    end
  end

  defp reserve_and_request(issue, result, runs, opts) do
    case Store.reserve_reruns(
           Keyword.get(opts, :ci_recovery_poll_id, :standalone),
           length(runs),
           Config.ci_recovery_max_per_poll(),
           Config.ci_recovery_max_per_hour(),
           opts
         ) do
      :ok -> persist_and_request(issue, result, runs, opts)
      {:error, :poll_limit_reached} -> held(result, "rerun_limit")
      {:error, {:hour_limit_reached, retry_at}} -> defer_reruns(issue, result, retry_at, opts)
      {:error, :ticket_exceeds_rerun_limit} -> attention(issue, result, "rerun_skipped", "ticket_exceeds_limit", opts)
      {:error, reason} -> rerun_error(issue, result, "rerun_unavailable", reason, opts)
    end
  end

  defp defer_reruns(issue, result, retry_at, opts) do
    hold = %{"sha" => result.head_sha, "retry_at" => retry_at}

    case update(issue, result, &Map.put(&1, "limit_hold", hold), opts) do
      {:ok, _entry} -> held(result, "rerun_limit")
      {:error, reason} -> rerun_error(issue, result, "rerun_unavailable", reason, opts)
    end
  end

  defp persist_and_request(issue, result, runs, opts) do
    case RetryEvidence.persist_attempt(issue, result, runs, check_ids(result), now(opts), opts) do
      {:ok, claimed_runs} -> request_reruns(issue, result, claimed_runs, opts)
      {:error, :interrupted_attempt_already_claimed} -> held(result, "rerun_pending")
      {:error, reason} -> rerun_error(issue, result, "rerun_unavailable", reason, opts)
    end
  end

  defp request_reruns(issue, result, runs, opts) do
    case Enum.reduce_while(runs, {:ok, []}, &rerun_request(&1, &2, result, opts)) do
      {:ok, _submitted} ->
        Safety.record_rerun(issue, result, runs, opts)
        held(result, "rerun_requested")

      {:error, reason, submitted} ->
        update(issue, result, &RetryEvidence.mark_submission_error(&1, result, reason, submitted), opts)
        rerun_error(issue, result, "rerun_failed", reason, opts)
    end
  end

  defp rerun_request(run, {:ok, submitted}, result, opts) do
    case InterruptedRun.request(run["id"], result, opts) do
      {:ok, _} -> {:cont, {:ok, [run["id"] | submitted]}}
      {:error, reason} -> {:halt, {:error, reason, submitted}}
    end
  end

  defp observe_rerun(issue, result, runs, attempt, opts) do
    fresh? = fresh_failures?(result, attempt)
    observations = if fresh?, do: Enum.map(runs, &CIRecovery.poll_rerun(&1, result.head_sha, opts)), else: []

    case Enum.find(observations, fn observation -> actions_denied?(observation) end) do
      {:error, reason} ->
        rerun_error(issue, result, "rerun_unavailable", reason, opts)

      nil ->
        if fresh? and Enum.zip(runs, observations) |> Enum.all?(&rerun_completed?(&1, result.head_sha)) do
          RetryEvidence.enqueue(result.head_sha, attempt, opts)
          maybe_retry_again(issue, result, attempt, opts)
        else
          await_attempt(issue, result, attempt, "rerun", opts)
        end
    end
  end

  defp maybe_retry_again(issue, result, attempt, opts) do
    limit = Keyword.get_lazy(opts, :ci_recovery_max_per_head, fn -> Config.settings!().agent.ci_recovery_max_per_head end)

    if retryable?(result, opts) and FlakePolicy.retry?(attempt["count"] || 1, limit) do
      case Store.read(to_string(issue.identifier || issue.id), result.pr_number, opts) do
        {:ok, entry} -> start_rerun(issue, result, entry, opts)
        {:error, reason} -> rerun_error(issue, result, "rerun_unavailable", reason, opts)
      end
    else
      result
    end
  end

  defp rerun_error(issue, result, kind, reason, opts) do
    mode = if actions_denied?(reason), do: "fallback", else: "transient"
    attention(issue, result, kind, reason, opts, mode)
  end

  # A transient GitHub error holds ten minutes; retry once, then retry a failed rerun POST.
  defp retry_transient(issue, %{head_sha: sha} = result, opts) do
    case update(issue, result, &RetryEvidence.clear_submission_error(&1, sha), opts) do
      {:ok, entry} -> recover_entry(issue, result, entry, Keyword.put(opts, :ci_recovery_retried, true))
      {:error, reason} -> attention(issue, result, "evidence_unavailable", reason, opts)
    end
  end

  defp actions_denied?({:error, reason}), do: actions_denied?(reason)
  defp actions_denied?({:invalid_actions_run, _id, observation}), do: actions_denied?(observation)
  defp actions_denied?({:github, _classification, %{status: status}}), do: status in [403, 404]
  defp actions_denied?(_), do: false

  defp fresh_failures?(result, attempt) do
    run_ids = MapSet.new(attempt["runs"], & &1["id"])
    checks = result.ci_failure_digest.checks
    names = MapSet.new(checks, & &1.name)

    retried = Enum.filter(checks, &MapSet.member?(run_ids, Safety.run_id(Map.get(&1, :url))))
    checks != [] and Enum.all?(result.failures, &MapSet.member?(names, &1.name)) and Enum.all?(retried, &(&1.id not in attempt["checks"]))
  end

  defp check_ids(result), do: result.ci_failure_digest.checks |> Enum.map(& &1.id) |> Enum.sort()

  defp rerun_completed?({run, {:ok, %{"head_sha" => sha, "status" => "completed", "run_attempt" => attempt}}}, sha), do: attempt > run["attempt"]
  defp rerun_completed?(_, _), do: false
  defp now(opts), do: Keyword.get(opts, :ci_recovery_now, System.system_time(:second))

  defp await_attempt(issue, result, %{"error" => error}, kind, opts), do: attention(issue, result, kind <> "_failed", error, opts)

  defp await_attempt(issue, result, attempt, kind, opts) do
    if now(opts) - attempt["requested_at"] >= 600,
      do: attention(issue, result, kind <> "_stuck", "No new head/workflow attempt within ten minutes", opts),
      else: held(result, kind <> "_pending")
  end

  @spec record_pass(map(), map(), keyword()) :: :ok | {:error, term()}
  def record_pass(issue, result, opts), do: FailureObservation.record_pass(issue, result, opts, &attention/5)

  @spec record_failure(map(), map(), keyword()) :: :ok | {:error, term()}
  def record_failure(issue, result, opts), do: FailureObservation.record_failure(issue, result, opts, &attention/5)

  defp update(issue, result, fun, opts), do: Store.update(to_string(issue.identifier || issue.id), result.pr_number, fun, opts)

  defp attention(issue, result, kind, reason, opts, mode \\ "hold") do
    tests = failure_names(result)
    mode = if mode == "transient" and opts[:ci_recovery_retried], do: "hold", else: mode
    hold = %{"sha" => result.head_sha, "reason" => kind, "tests" => tests, "mode" => mode, "failed" => result[:decision] == :failed}
    hold = if mode == "transient", do: Map.put(hold, "retry_at", now(opts) + 600), else: hold
    hold = if mode == "base", do: Map.put(hold, "since", now(opts)), else: hold
    message = "PR ##{Map.get(result, :pr_number)} CI recovery #{kind}: #{inspect(reason)}. Failing tests/checks: #{tests}"
    emitter = Keyword.get(opts, :alert_emitter, &Signal.alert/2)

    case update(issue, result, &(&1 |> Map.put("hold", hold) |> Map.delete("limit_hold")), opts) do
      {:ok, entry} ->
        unless kind in Map.get(entry, "attentions", []), do: emit_attention(issue, result, kind, message, emitter, opts)
        hold_result(result, hold)

      {:error, error} ->
        Logger.warning("CI recovery journal unavailable: #{inspect(error)}")
        emit_attention(issue, result, "journal_failed", message, emitter, opts)
        hold_result(result, hold)
    end
  end

  defp hold_result(result, %{"tests" => tests, "mode" => mode} = hold) do
    result = Map.put(result, :ci_recovery_tests, tests)

    if mode == "fallback" or (mode in ["hold", "base"] and result[:decision] == :failed),
      do: Map.put(result, :recovery, nil),
      else: held(result, hold["reason"])
  end

  defp base_gate(%{decision: :failed, head_sha: sha} = result, issue, entry, opts) do
    case RepoWideFailure.hold(result, opts) do
      :no_match -> base_cause(result, issue, entry, opts, sha)
      held -> held
    end
  end

  defp base_gate(result, _issue, _entry, _opts), do: result

  defp base_cause(result, issue, entry, opts, sha) do
    case BaseCause.classify(result, opts) do
      :caused_by_pr -> result
      cause -> hold_base_cause(result, issue, entry, opts, sha, "base_#{cause}")
    end
  end

  defp hold_base_cause(result, issue, entry, opts, sha, kind) do
    case entry do
      %{"hold" => %{"sha" => ^sha, "reason" => "base_unknown"} = hold} when kind == "base_unknown" -> unknown_base(result, hold, opts)
      %{"hold" => %{"sha" => ^sha, "reason" => ^kind}} -> held(result, kind)
      _ -> issue |> attention(result, kind, "base #{result[:base_sha] || "unknown"}", opts, "base") |> held(kind)
    end
  end

  defp unknown_base(result, hold, opts),
    do: if(now(opts) >= Map.get(hold, "since", 0) + @base_unknown_s, do: result, else: held(result, "base_unknown"))

  defp emit_attention(issue, result, kind, message, emitter, opts) do
    topic = "ticket.#{issue.identifier || issue.id}.pr.ci_recovery.#{kind}"

    if kind != "journal_failed" or AlertFeed.condition_state(topic, opts) != :firing do
      publish_attention(topic, issue, result, kind, message, emitter, opts)
    end
  end

  defp publish_attention(topic, issue, result, kind, message, emitter, opts) do
    case emitter.(topic, issue: issue, central: true, needs_attention: true, message: message, reason: message) do
      :ok -> update(issue, result, &Map.update(&1, "attentions", [kind], fn kinds -> Enum.uniq([kind | kinds]) end), opts)
      {:error, error} -> Logger.warning("CI recovery attention failed: #{inspect(error)}")
    end
  end

  defp failure_names(%{ci_recovery_tests: tests}) when is_binary(tests) and tests != "", do: tests
  defp failure_names(%{ci_failure_digest: %{tests: [_ | _] = tests}}), do: tests |> Enum.map(& &1.identity) |> Enum.uniq() |> Enum.join(", ")
  defp failure_names(result), do: result |> Map.get(:failures, []) |> Enum.map_join(", ", & &1.name)
  defp held(result, reason), do: result |> Map.put(:decision, :pending) |> Map.put(:pending_reason, :ci_recovery) |> Map.put(:recovery, reason)
end
