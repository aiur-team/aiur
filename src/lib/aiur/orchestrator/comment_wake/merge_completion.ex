defmodule Aiur.Orchestrator.CommentWake.MergeCompletion do
  @moduledoc false

  alias Aiur.{CurrentRunMembership, Issue, Signal}
  alias Aiur.Instance.LeaseStore
  alias Aiur.Orchestrator.{AgentTeardown, IssueSync, MembershipLifecycle, State, TicketTransition, TrackerTasks, WorkspaceCleanup}

  @spec apply(State.t(), String.t() | integer(), keyword()) :: State.t()
  def apply(state, identifier, opts) do
    identifier = to_string(identifier)
    running = State.find_running_by_identifier(state.running, identifier)
    issue = opts[:completed_issue] || (running || %{})[:issue] || Enum.find(Map.values(state.last_polled_issues), &(&1.identifier == identifier))

    case issue do
      %Issue{id: id} ->
        terminate = Keyword.get(opts, :terminate_running_issue_fun, &TicketTransition.apply_effect(&1, {:terminate, &2, &3}))

        state
        |> AgentTeardown.clear_terminal_retries(id, identifier)
        |> IssueSync.remember_issue(%{issue | state: "done"})
        |> terminate.(id, cleanup_workspace?(running, issue, opts))
        |> release_lease(issue, opts)

      nil ->
        state
    end
  end

  defp cleanup_workspace?(nil, _issue, _opts), do: true

  defp cleanup_workspace?(_running, issue, opts) do
    observe = Keyword.get(opts, :observe_membership_fun, &MembershipLifecycle.observe/2)
    set_pending = Keyword.get(opts, :set_terminal_verification_pending_fun, &CurrentRunMembership.set_terminal_verification_pending/2)

    with :ok <- MembershipLifecycle.record(issue, :completed, observe),
         result when result in [:ok, :skipped] <- CurrentRunMembership.set_terminal_verification_pending(set_pending, issue.tracker_identity, false) do
      clear = Keyword.get(opts, :clear_session_handle_fun, &WorkspaceCleanup.clear_session_handle/1)
      clear.(issue.identifier)
      true
    else
      _ ->
        mark_membership_unavailable(issue, set_pending, opts)
        false
    end
  end

  defp mark_membership_unavailable(issue, set_pending, opts) do
    mark = Keyword.get(opts, :mark_reconciled_fun, &CurrentRunMembership.mark_reconciled/1)
    _ = CurrentRunMembership.set_terminal_verification_pending(set_pending, issue.tracker_identity, true)
    _ = mark.(:unavailable)
    :ok
  rescue
    _error -> :ok
  catch
    _kind, _reason -> :ok
  end

  defp release_lease(state, issue, opts) do
    release = Keyword.get(opts, :release_merge_lease_fun)

    if release || LeaseStore.configured?() do
      TrackerTasks.run(
        state,
        {:release_merge_lease, issue.id},
        fn -> (release || (&LeaseStore.release/1)).(issue) end,
        fn current, result ->
          report_lease_result(result, issue, opts)
          current
        end
      )
    else
      state
    end
  end

  defp report_lease_result({:error, _} = result, issue, opts) do
    emit = Keyword.get(opts, :emit_alert_fun, &Signal.alert/2)

    emit.("ticket.#{issue.identifier}.agent.attention.merge_lease_release_failed",
      issue: issue,
      message: "Ticket ##{issue.identifier} completed, but its shared lease could not be released.",
      reason: "The lease store reported #{inspect(result, limit: 4, printable_limit: 200)}. The lease can expire after teardown.",
      needs_attention: true,
      severity: "warning"
    )
  end

  defp report_lease_result(_result, _issue, _opts), do: :ok
end
