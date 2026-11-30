defmodule Aiur.Orchestrator.TicketInput do
  @moduledoc false

  require Logger

  alias Aiur.{Issue, Tracker}
  alias Aiur.Orchestrator.{DispatchPolicy, Lifecycle, OperatorMessages, PauseGuard, PauseResume, ReworkGate, State, TicketTransition, TrackerTasks}

  @policy_path Path.expand("../../../priv/ticket_input_policy.json", __DIR__)
  @external_resource Path.relative_to(@policy_path, File.cwd!(), force: true)
  @actions @policy_path |> File.read!() |> Jason.decode!()

  @spec route(State.t(), String.t(), map(), keyword()) :: State.t()
  def route(state, identifier, %{author_trusted?: true} = event, opts) do
    current =
      case State.find_running_by_identifier(state.running, identifier) do
        %{issue: %Issue{} = issue} -> issue
        _ -> nil
      end

    # Live workers already have a tracker identity. For a worker that is gone
    # or parked, resolve the state again before claiming a new turn.
    case current && action(current) do
      "queue" -> enqueue(state, identifier, event)
      _ -> lookup(state, identifier, event, opts)
    end
  end

  def route(state, _identifier, _event, _opts), do: state

  defp lookup(state, identifier, event, opts) do
    fetch = Keyword.get(opts, :ticket_input_issue_fetcher, &Tracker.fetch_issue_states_by_ids/1)

    TrackerTasks.run(state, {:ticket_input_lookup, identifier}, fn -> fetch.([identifier]) end, fn
      current, {:ok, [%Issue{} = issue]} -> apply_lookup(current, issue, event, opts)
      current, {:error, reason} -> report_failure(current, identifier, reason)
      current, _missing -> current
    end)
  end

  defp apply_lookup(state, issue, event, opts) do
    case action(issue) do
      "queue" -> enqueue(state, issue.identifier, event)
      "rework" -> state |> enqueue(issue.identifier, event) |> maybe_wake(issue, opts)
      _ -> state
    end
  end

  defp action(issue), do: Map.get(@actions, DispatchPolicy.normalize_issue_state(issue.state))

  defp maybe_wake(state, issue, opts) do
    if wake_allowed?(state, issue) do
      TrackerTasks.run(state, {:ticket_input_rework, issue.id}, fn -> guarded_rework(issue, opts) end, fn
        current, :ok -> Lifecycle.wake_tick(current)
        current, {:skip, _reason} -> current
        current, {:error, reason} -> report_failure(current, issue.identifier, reason)
      end)
    else
      state
    end
  end

  defp wake_allowed?(state, issue) do
    entry = State.find_running_by_identifier(state.running, issue.identifier)

    not (Issue.held?(issue) or Issue.paused?(issue) or PauseGuard.paused?(state) or
           DispatchPolicy.blocked_on_decision?(issue, state.blocked_ticket_ids) or
           not DispatchPolicy.issue_routable_to_worker?(issue) or operator_hold?(state, entry))
  end

  defp operator_hold?(state, entry) when is_map(entry) do
    Map.get(entry, :operator_parked) == true or
      Map.get(entry, :paused_reason) in [:operator, :operator_pause] or
      PauseResume.current_pending_pause_reason(state, entry) in [:operator, :operator_pause]
  end

  defp operator_hold?(_state, nil), do: false

  defp guarded_rework(issue, opts) do
    write = Keyword.get(opts, :ticket_input_state_writer, &TicketTransition.write_state/3)

    # The input itself is the reason to resume. PR feedback keeps its own
    # unresolved-thread policy. Wait for a queued PR to finish landing.
    with {:ok, pr} <- ReworkGate.open_pr(issue.identifier, opts),
         {:ok, false} <- ReworkGate.approved_and_queued?(pr, opts) do
      write.(issue.id, "rework", writer: :comment_wake, expected_state: issue.state, identifier: issue.identifier)
    else
      {:ok, true} -> {:skip, :approved_and_queued}
      refused -> refused
    end
  end

  defp enqueue(state, identifier, event), do: OperatorMessages.enqueue_event_digest_item(state, identifier, [event], event)

  defp report_failure(state, identifier, reason) do
    Logger.warning("Ticket input wake deferred for issue #{identifier}: #{inspect(reason)}")
    state
  end
end
