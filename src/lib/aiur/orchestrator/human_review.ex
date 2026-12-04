defmodule Aiur.Orchestrator.HumanReview do
  @moduledoc """
  Owns orchestrator HumanReview behavior.
  Remote tracker work executes outside the orchestrator GenServer process.
  """

  require Logger
  alias Aiur.GitHub.Client, as: GitHubClient
  alias Aiur.Issue

  alias Aiur.Orchestrator.{
    AgentTeardown,
    DispatchPolicy,
    LifecycleFence,
    Reconciler,
    ReworkGate,
    ReworkTakeover,
    State,
    TicketTransition,
    TrackerTasks
  }

  alias Aiur.Signal

  @doc false
  @spec human_review_state?(binary() | term()) :: boolean()
  def human_review_state?(state_name) when is_binary(state_name) do
    DispatchPolicy.normalize_issue_state(state_name) == "human-review"
  end

  def human_review_state?(_), do: false

  @doc false
  @spec maybe_deactivate_human_review_issue(State.t(), Issue.t()) :: State.t()
  def maybe_deactivate_human_review_issue(%State{} = state, %Issue{} = issue) do
    maybe_deactivate_human_review_issue(state, issue, [])
  end

  @doc false
  @spec maybe_deactivate_human_review_issue(State.t(), Issue.t(), keyword()) :: State.t()
  def maybe_deactivate_human_review_issue(%State{} = state, %Issue{} = issue, opts)
      when is_list(opts) do
    entry = Map.get(state.running, issue.id)

    TrackerTasks.run(
      state,
      {:human_review_verify, issue.id},
      fn -> verify_human_review_ready(issue) end,
      fn current, result ->
        if TrackerTasks.same_runner?(Map.get(current.running, issue.id), entry) and
             not LifecycleFence.handoff_blocked?(current, issue) do
          apply_verification(current, issue, opts, result)
        else
          current
        end
      end
    )
  end

  defp apply_verification(state, issue, opts, result) do
    case result do
      :ok ->
        Signal.lifecycle(
          issue.identifier,
          get_in(state.running, [issue.id, :telemetry_attempt_id]),
          :review_pause,
          :point,
          %{cause: :human_review_ready, outcome: :accepted}
        )

        AgentTeardown.deactivate_running_issue(state, issue.id)

      # A reviewer verdict or invalid handoff evidence means the proposed
      # human-review transition was rejected. `rework` means "work exists and
      # was rejected" (#2075), so these failures restore that state.
      {:error, {kind, _detail} = reason}
      when kind in [:unverified_review_threads, :stale_pr_body_evidence, :missing_passing_pre_pr] ->
        reject_human_review_transition(state, issue, reason, opts)

      # Everything else the gate can return is an infrastructure or operational
      # fault, not a reviewer verdict: the open-PR search or viewer-login fetch
      # failed (rate limit, 5xx, timeout, auth), or the threads read could not
      # be classified. Reverting to `rework` on any of these strands a healthy
      # PR in a state whose rework turn has nothing to fix — the addressed
      # stale-CHANGES_REQUESTED loop #1756 keeps re-raising (#2400). Defer
      # instead: the ticket stays in `human-review` and the next poll
      # re-verifies, which is the same treatment a transient budget hold gets
      # (#2409).
      {:error, reason} ->
        defer_human_review_transition(state, issue, reason)
    end
  end

  defp verify_human_review_ready(%Issue{id: issue_id}) when is_binary(issue_id) do
    case Application.get_env(:aiur, :human_review_ready_verifier) do
      verifier when is_function(verifier, 1) ->
        verifier.(issue_id)

      _ ->
        verify_human_review_ready_with_tracker(issue_id)
    end
  end

  defp verify_human_review_ready(_issue), do: :ok

  defp defer_human_review_transition(%State{} = state, %Issue{} = issue, reason) do
    Logger.warning("human-review transition verification deferred: #{State.issue_context(issue)} reason=#{inspect(reason)}")

    state
  end

  defp verify_human_review_ready_with_tracker(issue_id) do
    if Aiur.CodeHost.available?() do
      client = github_client_module()

      if function_exported?(client, :verify_human_review_ready, 1) do
        client.verify_human_review_ready(issue_id)
      else
        :ok
      end
    else
      :ok
    end
  end

  defp reject_human_review_transition(%State{} = state, %Issue{} = issue, reason, opts) do
    issue_key = issue.id || issue.identifier
    rework_opts = Keyword.get(opts, :rework_opts, [])

    # A revert to `rework` is only meaningful against an open pull request: a
    # human-review ticket with no open PR has nothing a reviewer rejected, so
    # stamping `rework` would assert a verdict that never happened and strand
    # the ticket in a state nothing selects (#2075). With an open PR the revert
    # is the real "reviewer asked for changes" signal; without one the honest
    # restore is `todo` (make it dispatchable again, no verdict).
    entry = Map.get(state.running, issue.id)

    TrackerTasks.run(
      state,
      {:human_review_pr, issue.id},
      fn -> ReworkGate.open_pr(issue_key, rework_opts) end,
      fn current, result ->
        if TrackerTasks.same_runner?(Map.get(current.running, issue.id), entry) and
             not LifecycleFence.handoff_blocked?(current, issue) do
          apply_rejection(current, issue, issue_key, rework_opts, reason, result)
        else
          current
        end
      end
    )
  end

  defp apply_rejection(state, issue, issue_key, rework_opts, reason, result) do
    case result do
      {:ok, %{} = pr} ->
        # #2422 bound: the same head must not be reverted into `agent:rework`
        # indefinitely. A human-review revert already means unresolved review
        # threads (that is the gate that failed), so a reverted head that never
        # moves is a stuck condition — raise attention once and stop looping.
        revert_to_rework_with_bound(state, issue, issue_key, pr, rework_opts)

      {:skip, :no_open_pr} ->
        Logger.warning("human-review transition rejected for a ticket with no open PR; reverting to todo: #{State.issue_context(issue)} reason=#{inspect(reason)}")

        revert_human_review_state(state, issue, issue_key, "todo", "reverting to todo")

      {:error, pr_reason} ->
        Logger.warning("human-review rework revert deferred; open-PR check failed: #{State.issue_context(issue)} reason=#{inspect(pr_reason)}")

        state
    end
  end

  # Reverts a human-review ticket to `rework` while holding the #2422
  # rework-attempt bound: an open-PR head that keeps being rejected without
  # moving is a stuck condition, so once the same head has hit the bound the
  # revert is refused and a one-time attention is raised instead of looping.
  defp revert_to_rework_with_bound(%State{} = state, %Issue{} = issue, issue_key, pr, rework_opts) do
    head_sha = ReworkGate.head_sha(pr)

    case ReworkGate.verify_rework_attempt(
           state,
           to_string(issue_key),
           head_sha,
           rework_attempt_alert_opts(rework_opts)
         ) do
      {:ok, state} ->
        state
        |> revert_human_review_state(
          issue,
          issue_key,
          "rework",
          "reverting to rework",
          fn reverted ->
            State.bump_rework_attempt(reverted, to_string(issue_key), head_sha)
          end
        )

      {:skip, bound_reason, state} ->
        Logger.warning("human-review rework revert stopped by rework-attempt bound: #{State.issue_context(issue)} reason=#{inspect(bound_reason)}")

        if bound_reason == :rework_attempt_limit_reached do
          takeover_opts = Keyword.merge(Keyword.get(rework_opts, :takeover_opts, []), Keyword.take(rework_opts, [:emit_alert_fun]))
          revert_human_review_state(state, issue, issue_key, "rework", "starting automatic fixer takeover", {:fresh_takeover, pr, head_sha, takeover_opts})
        else
          state
        end
    end
  end

  defp rework_attempt_alert_opts(rework_opts) do
    case Keyword.get(rework_opts, :emit_alert_fun) do
      fun when is_function(fun, 2) -> [defer_rework_attempt_attention: true, emit_alert_fun: fun]
      _ -> [defer_rework_attempt_attention: true]
    end
  end

  defp revert_human_review_state(
         %State{} = state,
         %Issue{} = issue,
         issue_key,
         target_state,
         log_label,
         on_success \\ nil
       ) do
    Logger.warning("human-review transition rejected; #{log_label}: #{State.issue_context(issue)}")

    entry = Map.get(state.running, issue.id)

    TrackerTasks.run(
      state,
      {:human_review_write, issue.id},
      fn -> write_human_review_revert({issue, issue_key, target_state}) end,
      fn arg1, arg2 ->
        apply_human_review_revert(
          arg1,
          arg2,
          {entry, issue, log_label, on_success, target_state}
        )
      end
    )
  end

  defp github_client_module do
    Application.get_env(:aiur, :github_client_module, GitHubClient)
  end

  defp write_human_review_revert({issue, issue_key, target_state}) do
    TicketTransition.write_state(to_string(issue_key), target_state, writer: :human_review, expected_state: issue.state)
  end

  defp apply_human_review_revert(
         current,
         :ok,
         {entry, issue, _log_label, on_success, target_state}
       ) do
    if TrackerTasks.same_runner?(Map.get(current.running, issue.id), entry) and
         not LifecycleFence.handoff_blocked?(current, issue) do
      case on_success do
        fun when is_function(fun, 1) ->
          current
          |> Reconciler.maybe_reactivate_or_refresh(%{issue | state: target_state})
          |> fun.()

        {:fresh_takeover, pr, head_sha, takeover_opts} ->
          ReworkTakeover.dispatch(current, %{issue | state: target_state}, entry, pr, head_sha, takeover_opts)

        _ ->
          Reconciler.maybe_reactivate_or_refresh(current, %{issue | state: target_state})
      end
    else
      current
    end
  end

  defp apply_human_review_revert(
         current,
         {:error, update_reason},
         {_entry, issue, log_label, _on_success, _target_state}
       ) do
    Logger.warning("human-review #{log_label} failed: #{State.issue_context(issue)} reason=#{inspect(update_reason)}")

    current
  end
end
