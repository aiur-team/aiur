defmodule Aiur.AgentRunner.ReworkHandoff do
  @moduledoc false

  alias Aiur.AgentRunner.{AgentReviewHandoff, OverrideHandoff, ReworkFindings, ReworkHandoffGuard, TurnAlerts, TurnLoop}
  alias Aiur.CodeHost
  alias Aiur.GitHub.Client, as: GitHubClient
  alias Aiur.Orchestrator.{DispatchPolicy, ReworkGate, TicketTransition}

  @spec after_turn(Aiur.Issue.t(), map(), (-> term())) :: term()
  def after_turn(issue, turn_context, continue) do
    if DispatchPolicy.normalize_issue_state(issue.state) == "rework",
      do: handoff_if_ready(issue, turn_context, continue),
      else: continue.()
  end

  defp handoff_if_ready(issue, turn_context, continue) do
    if ReworkGate.operator_queue_empty?(turn_context.orchestrator, issue.identifier),
      do: handoff_completed_turn(issue, turn_context, continue),
      else: continue.()
  end

  defp handoff_completed_turn(issue, turn_context, continue) do
    opts = turn_context.opts

    case ReworkGate.completed_agent_handoff(issue.identifier, Keyword.get(opts, :rework_head_sha),
           include_pr: true,
           reviews_fetcher: Keyword.get(opts, :reviews_fetcher),
           pull_request_approval_fetcher: Keyword.get(opts, :pull_request_approval_fetcher),
           open_pr_fetcher: Keyword.get(opts, :open_pr_fetcher, &CodeHost.fetch_open_pull_request_for_branch/1),
           commit_ci_status_fetcher: Keyword.get(opts, :commit_ci_status_fetcher, &GitHubClient.fetch_commit_ci_status/1)
         ) do
      {:handoff, state, pr} -> if open_findings?(issue, opts), do: continue.(), else: write_handoff(issue, turn_context, state, pr)
      :none -> continue.()
    end
  end

  # #4654: a review with findings is handed back only through `aiur_set_ticket_state`, which checks the worker's answers.
  defp open_findings?(issue, opts) do
    case ReworkFindings.fetch(issue.identifier, opts) do
      {:ok, %{findings: []}} -> false
      _findings_or_unreadable -> true
    end
  end

  defp write_handoff(issue, turn_context, state, pr) do
    opts = turn_context.opts

    with :allow <- ReworkHandoffGuard.evidence_blockers(issue, state, turn_context[:workspace], opts),
         {:allow, _findings} <- ReworkHandoffGuard.findings_blockers(issue, state, turn_context[:workspace], opts),
         {:ok, decision} <- AgentReviewHandoff.check(issue, state, opts),
         :ok <- AgentReviewHandoff.verify_snapshot(decision, pr),
         :ok <- OverrideHandoff.await_store(issue.identifier, opts) do
      write_state(issue, turn_context, state, pr, decision)
    else
      {:refused, reason, message} -> {:error, {:rework_handoff_evidence_refused, reason, message}}
      {:error, reason} -> {:error, reason}
    end
  end

  defp write_state(issue, turn_context, state, pr, decision) do
    recorder = Keyword.get(turn_context.opts, :override_handoff_recorder, &OverrideHandoff.record/6)

    with :ok <- ReworkGate.check_expedite_pr(issue.id || issue.identifier, pr, turn_context.workspace, turn_context.worker_host, turn_context.opts),
         {:ok, ready_pr} <- AgentReviewHandoff.prepare(decision, pr, issue.identifier, turn_context.opts),
         :ok <- recorder.(issue.identifier, state, ready_pr, turn_context.workspace, turn_context.worker_host, turn_context.opts),
         :ok <- TicketTransition.write_state(issue.identifier, state, writer: :turn_loop) do
      AgentReviewHandoff.arm(decision, issue, turn_context.opts)
      TurnAlerts.emit_rework_handoff_alert(issue, turn_context.workspace, turn_context.worker_host, state)
      TurnLoop.return_completed(turn_context, %{issue | state: state})
    else
      {:error, reason} ->
        {:error, {:rework_handoff_state_write_failed, reason}}
    end
  end
end
