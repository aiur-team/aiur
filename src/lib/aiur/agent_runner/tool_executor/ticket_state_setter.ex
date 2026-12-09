defmodule Aiur.AgentRunner.ToolExecutor.TicketStateSetter do
  @moduledoc false

  alias Aiur.AgentRunner.{CiWaitTransition, HandoffCommandRetry, OverrideHandoff, ReworkHandoffGuard, TurnAlerts}
  alias Aiur.Orchestrator.Dispatcher.EmptyDispatch
  alias Aiur.Orchestrator.{ReworkGate, TicketTransition}

  @spec write(
          Aiur.Issue.t(),
          term(),
          map(),
          Path.t() | nil,
          String.t() | nil,
          keyword(),
          (Aiur.Issue.t() -> term()),
          (Aiur.Issue.t() -> keyword())
        ) :: term()
  def write(issue, state, coordination, workspace, worker_host, opts, coordination_key, operation_opts) do
    case tracker_issue_id(issue) do
      nil ->
        {:error, :no_issue_number}

      issue_id ->
        writer = state_writer(issue.identifier, coordination, workspace, worker_host, opts)
        clock = Keyword.get(opts, :handoff_retry_clock, fn -> System.monotonic_time(:second) end)
        handoff = fn -> ReworkHandoffGuard.write(issue, issue_id, state, workspace, worker_host, opts, writer) end
        operation = fn -> HandoffCommandRetry.run(coordination.handoff_command_retry, state, handoff, clock) end

        coordination.run.(coordination_key.(issue), operation, operation_opts.(issue))
    end
  end

  defp state_writer(identifier, coordination, workspace, worker_host, opts) do
    recorder = Keyword.get(opts, :override_handoff_recorder, &OverrideHandoff.record/6)

    fn id, target, agent_review ->
      receipt = fn pr -> record_handoff(id, identifier, target, pr, workspace, worker_host, opts, recorder) end

      coordination
      |> Map.merge(%{
        worker_handoff_receipt: receipt,
        handoff_workspace: workspace,
        outside_blocker: Keyword.get(opts, :outside_blocker),
        agent_review_snapshot: agent_review,
        agent_review_opts: opts
      })
      |> CiWaitTransition.write(id, target)
      |> tap(&note_refused_handoff(&1, identifier))
      |> tap(&alert_draft_handoff(&1, identifier, workspace, worker_host))
    end
  end

  defp note_refused_handoff({:error, reason}, identifier), do: EmptyDispatch.note_handoff_error(identifier, reason)
  defp note_refused_handoff(_result, _identifier), do: :ok

  defp record_handoff(id, identifier, target, pr, workspace, worker_host, opts, recorder) do
    with :ok <- ReworkGate.check_expedite_pr(id, pr, workspace, worker_host, opts),
         :ok <- recorder.(identifier, target, pr, workspace, worker_host, opts) do
      TicketTransition.record_worker_review(identifier, pr, workspace, worker_host, opts)
    end
  end

  defp alert_draft_handoff({:ok, %{draft_pull_request: number, outside_blocker: reason}}, identifier, workspace, worker_host),
    do: TurnAlerts.emit_draft_handoff_alert(identifier, number, reason, workspace, worker_host)

  defp alert_draft_handoff(_result, _identifier, _workspace, _worker_host), do: :ok

  defp tracker_issue_id(issue) do
    case Map.get(issue, :id) || Map.get(issue, :identifier) do
      id when is_binary(id) and id != "" -> id
      id when is_integer(id) -> Integer.to_string(id)
      _ -> nil
    end
  end
end
