defmodule Aiur.Orchestrator.CommentWake.MergeCompletion do
  @moduledoc false

  alias Aiur.{CurrentRunMembership, Issue}
  alias Aiur.Orchestrator.{AgentTeardown, MembershipLifecycle, State}

  @spec apply(State.t(), String.t() | integer(), function(), function(), function(), function(), function(), Issue.t() | nil) :: State.t()
  def apply(
        state,
        identifier,
        clear_session_handle_fun,
        observe_membership_fun,
        terminate_running_issue_fun,
        mark_reconciled_fun,
        set_terminal_verification_pending_fun,
        issue
      ) do
    running = State.find_running_by_identifier(state.running, identifier)
    issue = issue || (running || %{})[:issue] || Enum.find(Map.values(state.last_polled_issues), &(&1.identifier == to_string(identifier)))

    case issue do
      %Issue{id: id} ->
        state = AgentTeardown.clear_terminal_retries(state, id, to_string(identifier))

        finish_merged_worker(
          state,
          running,
          issue,
          {identifier, clear_session_handle_fun, observe_membership_fun, terminate_running_issue_fun, mark_reconciled_fun, set_terminal_verification_pending_fun}
        )

      nil ->
        state
    end
  end

  defp finish_merged_worker(state, nil, issue, {_identifier, _clear, _observe, terminate, _mark, _pending}),
    do: terminate.(state, issue.id, true)

  defp finish_merged_worker(
         state,
         _running,
         issue,
         {identifier, clear_session_handle_fun, observe_membership_fun, terminate_running_issue_fun, mark_reconciled_fun, set_terminal_verification_pending_fun}
       ) do
    record_merged_issue_terminal(state, identifier, issue, clear_session_handle_fun, observe_membership_fun, terminate_running_issue_fun, mark_reconciled_fun, set_terminal_verification_pending_fun)
  end

  defp record_merged_issue_terminal(
         state,
         identifier,
         issue,
         clear_session_handle_fun,
         observe_membership_fun,
         terminate_running_issue_fun,
         mark_reconciled_fun,
         set_terminal_verification_pending_fun
       ) do
    case MembershipLifecycle.record(issue, :completed, observe_membership_fun) do
      :ok ->
        finalize_merged_issue_terminal(
          state,
          identifier,
          issue,
          clear_session_handle_fun,
          terminate_running_issue_fun,
          mark_reconciled_fun,
          set_terminal_verification_pending_fun
        )

      {:error, :membership_observation_failed} ->
        retain_merged_issue_for_terminal_verification(
          state,
          issue,
          mark_reconciled_fun,
          set_terminal_verification_pending_fun
        )
        |> terminate_running_issue_fun.(issue.id, false)
    end
  end

  defp finalize_merged_issue_terminal(
         state,
         identifier,
         issue,
         clear_session_handle_fun,
         terminate_running_issue_fun,
         mark_reconciled_fun,
         set_terminal_verification_pending_fun
       ) do
    case CurrentRunMembership.set_terminal_verification_pending(
           set_terminal_verification_pending_fun,
           issue.tracker_identity,
           false
         ) do
      result when result in [:ok, :skipped] ->
        clear_session_handle_fun.(identifier)
        terminate_running_issue_fun.(state, issue.id, true)

      :error ->
        retain_merged_issue_for_terminal_verification(
          state,
          issue,
          mark_reconciled_fun,
          set_terminal_verification_pending_fun
        )
        |> terminate_running_issue_fun.(issue.id, false)
    end
  end

  defp retain_merged_issue_for_terminal_verification(
         state,
         issue,
         mark_reconciled_fun,
         set_terminal_verification_pending_fun
       ) do
    safely_mark_membership_unavailable(
      mark_reconciled_fun,
      set_terminal_verification_pending_fun,
      issue.tracker_identity
    )

    state
  end

  defp safely_mark_membership_unavailable(
         mark_reconciled_fun,
         set_terminal_verification_pending_fun,
         identity
       ) do
    _ =
      CurrentRunMembership.set_terminal_verification_pending(
        set_terminal_verification_pending_fun,
        identity,
        true
      )

    _ = mark_reconciled_fun.(:unavailable)
    :ok
  rescue
    _error -> :ok
  catch
    _kind, _reason -> :ok
  end
end
