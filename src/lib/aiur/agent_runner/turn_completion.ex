defmodule Aiur.AgentRunner.TurnCompletion do
  # Cohesion: final state, retry, no-op and handoff decisions share one turn
  # context and return through the same runner completion contract.
  @moduledoc false

  require Logger
  alias Aiur.AgentCompaction.Handoff

  alias Aiur.AgentRunner.{
    AgentReviewHandoff,
    DependencyHold,
    GitHubRefreshOutage,
    MergedNoop,
    NoopFloor,
    NoopWait,
    ReworkFindings,
    ReworkHandoff,
    ReworkHandoffGuard,
    SessionIdentity,
    TurnAlerts,
    TurnLoop,
    TurnProgress
  }

  alias Aiur.CodingAgent.CapacityGate
  alias Aiur.{Commands, Config, Issue, SessionHandle}
  alias Aiur.Commands.OptionalDefaults
  alias Aiur.GitHub.Client, as: GitHubClient
  alias Aiur.Orchestrator.{DispatchPolicy, ReworkGate, TicketTransition}

  @fresh_thread_after_noops 2

  @doc false
  @spec capture_final_baseline(map()) :: map()
  def capture_final_baseline(%{max_turns: limit, turn_number: limit} = context) when limit in [1, 2] do
    %{prompt: prompt, workspace: workspace, worker_host: worker_host, issue: issue, opts: opts} = context

    if is_integer(noop_turn_cap(opts)) do
      Map.put(context, :before_turn_limit, TurnProgress.witness(prompt, workspace, worker_host, issue, opts))
    else
      context
    end
  end

  def capture_final_baseline(context), do: context

  @spec finalize_turn_completion(map(), map(), map(), fun()) :: term()
  def finalize_turn_completion(turn_context, app_session, turn_session, message_handler) do
    %{
      workspace: workspace,
      issue: issue,
      issue_state_fetcher: issue_state_fetcher,
      turn_number: turn_number,
      max_turns: max_turns
    } = turn_context

    Logger.info(
      "Completed agent run for #{Aiur.AgentRunner.issue_context(issue)} session_id=#{turn_session[:session_id]} workspace=#{workspace} turn=#{turn_number}/#{TurnLoop.max_turns_display(max_turns)}"
    )

    # #7958: reconcile the turn's USD hold; a source past a hard USD limit starts no new turn.
    backend = SessionIdentity.session_backend_label(app_session)
    CapacityGate.turn_ended(issue, backend, turn_context.opts)

    case TurnLoop.continue_with_issue?(issue, issue_state_fetcher, Map.get(turn_context, :opts, [])) do
      {:continue, refreshed_issue} when is_nil(max_turns) or turn_number < max_turns ->
        continue_within_limits(turn_context, app_session, refreshed_issue, message_handler, backend)

      {:continue, refreshed_issue} ->
        Logger.info("aiur_autonomous_loop phase=max_turns_reached elapsed_ms=#{Aiur.Boot.elapsed_ms()} identifier=#{refreshed_issue.identifier} turn=#{turn_number}/#{max_turns}")

        Logger.info("Reached agent.max_turns for #{Aiur.AgentRunner.issue_context(refreshed_issue)} with issue still active; returning control to orchestrator")

        continue_unless_noop_bound(turn_context, app_session, refreshed_issue, message_handler)

      {:done, refreshed_issue} ->
        Logger.info("aiur_autonomous_loop phase=done elapsed_ms=#{Aiur.Boot.elapsed_ms()} identifier=#{refreshed_issue.identifier} reason=issue_inactive")

        Handoff.run(turn_context, app_session, refreshed_issue)
        TurnLoop.return_completed(turn_context, refreshed_issue)

      {:error, {:issue_state_refresh_failed, reason}} = error ->
        GitHubRefreshOutage.retry(turn_context, app_session, issue, reason, error)
    end
  end

  defp continue_within_limits(turn_context, app_session, refreshed_issue, message_handler, backend) do
    if CapacityGate.stop_new_turns?(backend, turn_context.opts) do
      Logger.info("aiur_autonomous_loop phase=capacity_limit_reached identifier=#{refreshed_issue.identifier} backend=#{backend}; returning control to orchestrator")
      TurnLoop.return_completed(turn_context, refreshed_issue)
    else
      ReworkHandoff.after_turn(refreshed_issue, turn_context, fn ->
        continue_unless_noop_bound(turn_context, app_session, refreshed_issue, message_handler)
      end)
    end
  end

  # #2806: fold turn progress into the no-op counter and hand off once an
  # unproductive run reaches its cap. Productive turns reset the counter.
  defp continue_unless_noop_bound(turn_context, app_session, refreshed_issue, message_handler) do
    %{
      workspace: workspace,
      worker_host: worker_host,
      opts: opts,
      turn_number: turn_number,
      max_turns: max_turns,
      prompt: prompt
    } = turn_context

    witness = TurnProgress.witness(prompt, workspace, worker_host, refreshed_issue, opts)
    previous = TurnProgress.from_opts(opts)
    previous = final_turn_baseline(previous, turn_context[:before_turn_limit], witness)
    {verdict, progress} = TurnProgress.observe(previous, witness)
    cap = noop_turn_cap(opts)
    turn_limit? = is_integer(max_turns) and turn_number >= max_turns

    if verdict == :noop, do: forget_concluded_thread(refreshed_issue)

    case apply_optional_command_default(refreshed_issue) do
      {:ok, true} when verdict == :noop ->
        TurnLoop.return_completed(turn_context, refreshed_issue)

      {:ok, _optional?} when verdict == :noop ->
        handle_noop_turn(turn_context, app_session, refreshed_issue, progress, witness, cap, message_handler, turn_limit?)

      {:ok, _optional?} when turn_limit? ->
        stop_on_turn_limit(turn_context, refreshed_issue)

      {:ok, _optional?} ->
        continue_productive_turn(turn_context, app_session, refreshed_issue, progress, turn_number, max_turns, opts)

      {:error, reason} ->
        {:error, {:optional_command_default_failed, reason}}
    end
  end

  defp final_turn_baseline(progress, %{workspace: digest} = before, %{workspace: digest}) when is_binary(digest),
    do: %{progress | witness: before}

  defp final_turn_baseline(progress, _before, _after), do: progress

  defp apply_optional_command_default(issue) do
    case Commands.nonblocking_question_pause?(issue.identifier) do
      {:ok, true} ->
        case OptionalDefaults.apply(issue.identifier) do
          :ok -> {:ok, true}
          {:error, reason} -> {:error, reason}
        end

      _other ->
        {:ok, false}
    end
  end

  defp continue_productive_turn(turn_context, app_session, issue, progress, turn_number, max_turns, opts) do
    Logger.info(
      "aiur_autonomous_loop phase=recurse elapsed_ms=#{Aiur.Boot.elapsed_ms()} identifier=#{issue.identifier} turn=#{turn_number + 1}/#{TurnLoop.max_turns_display(max_turns)} reason=turn_completed noop_turns=#{progress.consecutive_noops}"
    )

    Logger.info("Continuing agent run for #{Aiur.AgentRunner.issue_context(issue)} after normal turn completion turn=#{turn_number}/#{TurnLoop.max_turns_display(max_turns)}")

    TurnLoop.continue_issue_turn(
      %{
        turn_context
        | issue: issue,
          turn_number: turn_number + 1,
          opts: Keyword.put(opts, :turn_progress, progress)
      },
      app_session
    )
  end

  defp handle_noop_turn(turn_context, app_session, issue, progress, witness, cap, message_handler, turn_limit?) do
    case MergedNoop.handoff(turn_context, issue, progress) do
      {:handoff, result} ->
        result

      :none when progress.consecutive_noops >= @fresh_thread_after_noops and is_map_key(app_session, :resumed) and app_session.resumed ->
        restart_on_fresh_thread(turn_context, issue, progress)

      :none ->
        if noop_bound_tripped?(turn_context, progress, cap, turn_limit?) do
          stop_on_noop_bound(turn_context, issue, progress, witness, cap)
        else
          park_or_stop_on_turn_limit(turn_context, app_session, message_handler, issue, progress, turn_limit?)
        end
    end
  end

  # A thread whose last turn changed nothing has concluded its work, and
  # resuming it reproduces the same empty turn: requeued tickets resumed such
  # threads, each turn ended in seconds, and the no-op bound sent them to
  # `agent:error` (OGM core #1433). Forget it so the next dispatch starts a
  # fresh thread from the workpad and branch; the live session is unaffected.
  defp forget_concluded_thread(%Issue{identifier: identifier}) when is_binary(identifier) do
    SessionHandle.drop_thread(identifier)
  rescue
    error -> Logger.warning("Could not forget the concluded thread for #{identifier}: #{inspect(error)}")
  end

  defp forget_concluded_thread(_issue), do: :ok

  # A resumed thread that has run consecutive empty turns ends the run before
  # the no-op bound can fail the ticket. The thread is already forgotten, so
  # the orchestrator's redispatch starts fresh; a fresh thread is never
  # restarted this way, so the ordinary bound still ends a ticket with no work.
  defp restart_on_fresh_thread(turn_context, issue, progress) do
    Logger.warning(
      "aiur_autonomous_loop phase=fresh_thread_restart identifier=#{issue.identifier} turn=#{turn_context.turn_number} noop_turns=#{progress.consecutive_noops}; resumed thread concluded with no work, returning control for a fresh thread"
    )

    TurnLoop.return_completed(turn_context, issue)
  end

  defp noop_bound_tripped?(_context, _progress, cap, _turn_limit?) when not is_integer(cap), do: false
  defp noop_bound_tripped?(_context, _progress, _cap, true), do: true

  defp noop_bound_tripped?(context, progress, cap, false),
    do: progress.consecutive_noops >= cap and NoopFloor.stalled?(progress, context)

  defp park_or_stop_on_turn_limit(turn_context, _app_session, _message_handler, issue, _progress, true),
    do: stop_on_turn_limit(turn_context, issue)

  defp park_or_stop_on_turn_limit(turn_context, app_session, message_handler, issue, progress, false),
    do: NoopWait.park(turn_context, app_session, message_handler, issue, progress)

  # The bound must leave a durable record, not a bare `Logger.info` (#2797): a
  # ticket-scoped needs-attention alert naming the ticket, the count, and the
  # state label that kept the loop alive. A rework run whose head is newer than
  # its blocking review gets a review handoff (#3971); one with no push fails.
  @doc false
  @spec stop_on_noop_bound(map(), Issue.t(), map(), map(), pos_integer()) :: term()
  def stop_on_noop_bound(turn_context, refreshed_issue, progress, witness, cap) do
    %{turn_number: turn_number, max_turns: max_turns} = turn_context

    Logger.warning(
      "aiur_autonomous_loop phase=noop_bound_reached elapsed_ms=#{Aiur.Boot.elapsed_ms()} identifier=#{refreshed_issue.identifier} turn=#{turn_number}/#{TurnLoop.max_turns_display(max_turns)} noop_turns=#{progress.consecutive_noops} cap=#{cap}"
    )

    if DependencyHold.waiting?(refreshed_issue, turn_context.opts) do
      TurnLoop.return_completed(turn_context, refreshed_issue)
    else
      case noop_handoff(turn_context, refreshed_issue) do
        {:handoff, result} ->
          result

        :none ->
          complete_noop_bound_without_handoff(turn_context, refreshed_issue, progress, witness, cap)

        {:error, reason} ->
          log_refused_handoff(refreshed_issue, reason)
          complete_noop_bound_without_handoff(turn_context, refreshed_issue, progress, witness, cap)
      end
    end
  end

  # A refused or failed handoff write is not an agent crash: the run stops
  # without the handoff, as a park does, instead of spending a retry attempt.
  defp log_refused_handoff(issue, reason),
    do: Logger.warning("Stopped-agent handoff not written for #{Aiur.AgentRunner.issue_context(issue)}: #{inspect(reason)}")

  @doc "Handoff for a no-op turn; the bound and the park share these opts (#3971)."
  @spec noop_handoff(map(), Aiur.Issue.t()) :: {:handoff, term()} | :none | {:error, term()}
  def noop_handoff(turn_context, issue) do
    opts = Keyword.put(turn_context.opts, :superseded_review_handoff?, noop_failure_state(issue, turn_context.opts) == "error")
    transition_agent_handoff(%{turn_context | opts: opts}, issue)
  end

  @doc false
  @spec complete_noop_bound_without_handoff(map(), Issue.t(), map(), map(), pos_integer()) :: term()
  def complete_noop_bound_without_handoff(turn_context, issue, progress, witness, cap) do
    if DispatchPolicy.normalize_issue_state(issue.state) != "rework" and ci_pending_at_head?(issue, turn_context.opts) do
      wait_for_ci_at_noop_bound(turn_context, issue, progress, witness, cap)
    else
      if DispatchPolicy.normalize_issue_state(issue.state) != "rework" and draft_pr?(issue, turn_context.opts) do
        rework_draft_at_noop_bound(turn_context, issue, progress, witness, cap)
      else
        complete_noop_bound_without_ci_wait(turn_context, issue, progress, witness, cap)
      end
    end
  end

  @draft_rework_message "Draft PRs do not run CI, so waiting for the gate never ends. Fix any failing checks you can see, mark the PR ready (`gh pr ready`), then wait for CI."

  # #8743: a worker idling on a draft PR is not broken; tell it how to proceed.
  defp rework_draft_at_noop_bound(turn_context, issue, progress, witness, cap) do
    %{workspace: workspace, worker_host: worker_host, turn_number: turn_number} = turn_context

    with :ok <- TicketTransition.write_comment(issue.identifier, @draft_rework_message, writer: :turn_loop),
         :ok <- TicketTransition.write_state(issue.identifier, "rework", writer: :turn_loop) do
      reworked = %{issue | state: "rework"}
      emit_noop_bound_alert(reworked, workspace, worker_host, progress, witness, cap, turn_number)
      TurnLoop.return_completed(turn_context, reworked)
    else
      {:error, reason} -> {:error, {:noop_bound_state_write_failed, reason}}
    end
  end

  # #8740: a worker that pushed and is only waiting on CI is not stuck; the CI
  # lifecycle resumes it on the result. Unreadable CI or PR keeps the old stop;
  # rework keeps it too, since a head's red checks wake the lifecycle only once.
  defp ci_pending_at_head?(issue, opts) do
    fetcher = Keyword.get(opts, :commit_ci_status_fetcher, &GitHubClient.fetch_commit_ci_status/1)

    with {:ok, pr} <- ReworkGate.open_pr(issue.identifier, opts),
         false <- Map.get(pr, "draft") == true,
         head when is_binary(head) and head != "" <- ReworkGate.head_sha(pr),
         {:ok, %{check_runs: runs, commit_status: status}} <- fetcher.(head) do
      Enum.any?(runs, &(Map.get(&1, "status") in ~w(waiting requested pending in_progress queued))) or
        get_in(status, ["state"]) == "pending"
    else
      _no_pending_ci -> false
    end
  end

  defp wait_for_ci_at_noop_bound(turn_context, issue, progress, witness, cap) do
    %{workspace: workspace, worker_host: worker_host, turn_number: turn_number} = turn_context

    case TicketTransition.write_state(issue.identifier, "ci-wait", writer: :turn_loop, expected_state: issue.state) do
      :ok ->
        waiting = %{issue | state: "ci-wait"}
        emit_noop_bound_alert(waiting, workspace, worker_host, progress, witness, cap, turn_number)
        TurnLoop.return_completed(turn_context, waiting)

      {:error, reason} ->
        {:error, {:noop_bound_state_write_failed, reason}}
    end
  end

  defp complete_noop_bound_without_ci_wait(turn_context, issue, progress, witness, cap) do
    %{workspace: workspace, worker_host: worker_host, turn_number: turn_number} = turn_context

    case noop_bound_disposition(issue, turn_context.opts) do
      :handoff ->
        # A no-op park must not reach review past a PR body the handback guard refuses.
        with :allow <- ReworkHandoffGuard.evidence_blockers(issue, "human-review", workspace, turn_context.opts),
             {:ok, decision} <- AgentReviewHandoff.check(issue, "human-review", turn_context.opts) do
          finish_noop_handoff(turn_context, issue, progress, witness, cap, decision)
        else
          # Left active, the stopped ticket is redispatched within a minute and
          # loops through the same no-op turns, holding a slot for hours.
          {:refused, _reason, _message} ->
            fail_noop_bound(turn_context, issue, "error", progress, witness, cap)
        end

      :keep_rework ->
        emit_noop_bound_alert(issue, workspace, worker_host, progress, witness, cap, turn_number)
        TurnLoop.return_completed(turn_context, issue)

      {:fail, state_name} ->
        fail_noop_bound(turn_context, issue, state_name, progress, witness, cap)
    end
  end

  defp fail_noop_bound(turn_context, issue, state_name, progress, witness, cap) do
    %{workspace: workspace, worker_host: worker_host, turn_number: turn_number} = turn_context

    case TicketTransition.write_state(issue.identifier, state_name, writer: :turn_loop) do
      :ok ->
        failed_issue = %{issue | state: state_name}
        emit_noop_bound_alert(failed_issue, workspace, worker_host, progress, witness, cap, turn_number)
        TurnLoop.return_completed(turn_context, failed_issue)

      {:error, reason} ->
        {:error, {:noop_bound_state_write_failed, reason}}
    end
  end

  # A no-op stop with no open PR has nothing to review. Record the reason and
  # leave dispatch with an inactive state. An unreadable PR keeps the review handoff.
  defp finish_noop_handoff(turn_context, issue, progress, witness, cap, decision) do
    %{workspace: workspace, worker_host: worker_host, turn_number: turn_number} = turn_context
    reason = "Agent reached the no-op turn limit without making progress."
    fetcher = Keyword.get(turn_context.opts, :open_pr_fetcher, &Aiur.CodeHost.fetch_open_pull_request_for_branch/1)
    lookup = ReworkGate.open_pr(issue.identifier, open_pr_fetcher: fetcher)

    with {:ok, pr} <- verify_noop_review_snapshot(decision, lookup),
         {:ok, _ready_pr} <- AgentReviewHandoff.prepare(decision, pr, issue.identifier, turn_context.opts),
         :ok <- TicketTransition.write_comment(issue.identifier, reason, writer: :turn_loop),
         {:ok, stopped_issue} <- write_noop_disposition(issue, match?({:skip, :no_open_pr}, lookup)) do
      AgentReviewHandoff.arm(decision, issue, turn_context.opts)
      emit_noop_bound_alert(stopped_issue, workspace, worker_host, progress, witness, cap, turn_number)
      TurnLoop.return_completed(turn_context, stopped_issue)
    else
      {:error, {:agent_review_evidence_missing, _} = refusal} -> {:error, refusal}
      {:error, {:agent_review_mark_ready_failed, _} = refusal} -> {:error, refusal}
      {:error, {:state, write_reason}} -> {:error, {:noop_bound_state_write_failed, write_reason}}
      {:error, comment_reason} -> {:error, {:noop_bound_comment_write_failed, comment_reason}}
    end
  end

  defp verify_noop_review_snapshot(decision, {:ok, pr}) do
    with :ok <- AgentReviewHandoff.verify_snapshot(decision, pr), do: {:ok, pr}
  end

  defp verify_noop_review_snapshot(decision, {:skip, :no_open_pr}), do: verify_noop_review_snapshot(decision, {:ok, nil})
  defp verify_noop_review_snapshot(:skip, {:error, _reason}), do: {:ok, nil}
  defp verify_noop_review_snapshot(_decision, {:error, _reason} = error), do: error

  defp write_noop_disposition(issue, no_open_pr?) do
    state = if no_open_pr?, do: "error", else: "human-review"

    case TicketTransition.write_state(issue.identifier, state, writer: :turn_loop, expected_state: issue.state) do
      :ok -> {:ok, %{issue | state: state}}
      {:error, reason} -> {:error, {:state, reason}}
    end
  end

  defp emit_noop_bound_alert(issue, workspace, worker_host, progress, witness, cap, turn_number) do
    TurnAlerts.emit_noop_turn_bound_alert(issue, workspace, worker_host, %{
      consecutive_noops: progress.consecutive_noops,
      cap: cap,
      turn_number: turn_number,
      unchanged: TurnProgress.unchanged_witnesses(witness)
    })
  end

  defp stop_on_turn_limit(turn_context, refreshed_issue) do
    case transition_agent_handoff(turn_context, refreshed_issue) do
      {:handoff, result} ->
        result

      :none ->
        TurnLoop.return_completed(turn_context, refreshed_issue)

      {:error, reason} ->
        log_refused_handoff(refreshed_issue, reason)
        TurnLoop.return_completed(turn_context, refreshed_issue)
    end
  end

  @doc false
  @spec transition_agent_handoff(map(), Issue.t()) :: {:handoff, term()} | :none | {:error, term()}
  def transition_agent_handoff(turn_context, refreshed_issue) do
    %{workspace: workspace, worker_host: worker_host, opts: opts} = turn_context

    case stopped_agent_handoff(refreshed_issue, workspace, worker_host, opts) do
      {:handoff, state} ->
        case open_review_findings(refreshed_issue, opts) do
          [] ->
            handoff_after_evidence_check(turn_context, refreshed_issue, state, workspace, worker_host, opts)

          findings ->
            TurnAlerts.emit_rework_findings_open_alert(refreshed_issue, workspace, worker_host, findings)
            :none
        end

      :none ->
        :none
    end
  end

  # #5746: a run stopped by a turn cap must not hand back a review whose findings only `aiur_set_ticket_state` can
  # verify. An unreadable review keeps the previous handback.
  defp open_review_findings(issue, opts) do
    case ReworkFindings.fetch(issue.identifier, opts) do
      {:ok, %{findings: findings}} -> findings
      {:error, _reason} -> []
    end
  end

  defp handoff_after_evidence_check(turn_context, issue, state, workspace, worker_host, opts) do
    with :allow <- ReworkHandoffGuard.evidence_blockers(issue, state, workspace, opts),
         {:ok, decision} <- AgentReviewHandoff.check(issue, state, opts),
         {:ok, _pr} <- AgentReviewHandoff.prepare(decision, issue.identifier, opts),
         :ok <- TicketTransition.write_state(issue.identifier, state, writer: :turn_loop) do
      AgentReviewHandoff.arm(decision, issue, opts)
      TurnAlerts.emit_rework_handoff_alert(issue, workspace, worker_host, state)
      {:handoff, TurnLoop.return_completed(turn_context, %{issue | state: state})}
    else
      {:refused, reason, message} -> {:error, {:rework_handoff_evidence_refused, reason, message}}
      {:error, reason} -> {:error, {:rework_handoff_state_write_failed, reason}}
    end
  end

  defp stopped_agent_handoff(issue, workspace, worker_host, opts) do
    ReworkGate.stopped_agent_handoff(issue.identifier, Keyword.get(opts, :rework_head_sha),
      open_pr_fetcher: Keyword.get(opts, :open_pr_fetcher, &Aiur.CodeHost.fetch_open_pull_request_for_branch/1),
      commit_ci_status_fetcher: Keyword.get(opts, :commit_ci_status_fetcher, &GitHubClient.fetch_commit_ci_status/1),
      superseded_review_handoff?: Keyword.get(opts, :superseded_review_handoff?, false),
      reviews_fetcher: Keyword.get(opts, :reviews_fetcher),
      workspace: workspace,
      worker_host: worker_host
    )
  end

  @doc false
  @spec noop_failure_state(Issue.t(), keyword()) :: String.t() | nil
  def noop_failure_state(issue, opts) do
    case noop_bound_disposition(issue, opts) do
      {:fail, state_name} -> state_name
      _other -> nil
    end
  end

  defp noop_bound_disposition(issue, opts) do
    case DispatchPolicy.normalize_issue_state(issue.state) do
      "rework" -> if open_review_findings(issue, opts) == [] and not draft_pr?(issue, opts), do: {:fail, "error"}, else: :keep_rework
      _ -> :handoff
    end
  end

  defp draft_pr?(issue, opts), do: match?({:ok, %{"draft" => true}}, ReworkGate.open_pr(issue.identifier, opts))

  # nil / 0 disables the bound, matching how `agent.max_turns` reads "uncapped".
  @doc false
  @spec noop_turn_cap(keyword()) :: pos_integer() | nil
  def noop_turn_cap(opts) do
    opts
    |> Keyword.get(:max_consecutive_noop_turns, Config.agent_max_consecutive_noop_turns())
    |> case do
      cap when is_integer(cap) and cap > 0 -> cap
      _disabled -> nil
    end
  end
end
