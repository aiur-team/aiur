defmodule Aiur.Orchestrator.TicketInput do
  @moduledoc false

  alias Aiur.{Issue, Tracker}
  alias Aiur.Orchestrator.CommentWake.ReworkRetries
  alias Aiur.Orchestrator.{DispatchPolicy, Lifecycle, MergeStateWriter, OperatorMessages, PauseGuard, PauseResume, ReworkGate, State, TicketTransition, TrackerTasks}

  @policy_path Path.expand("../../../priv/ticket_input_policy.json", __DIR__)
  @external_resource Path.relative_to(@policy_path, File.cwd!(), force: true)
  @actions @policy_path |> File.read!() |> Jason.decode!()

  @spec route(State.t(), String.t(), map(), keyword()) :: State.t()
  def route(state, identifier, %{author_trusted?: true} = event, opts) do
    case running_entry(state, identifier) do
      %{issue: %Issue{} = issue} = entry ->
        if State.live_active_running_entry?(entry),
          do: apply_action(state, identifier, event, opts, 1, action("live", issue.state)),
          else: lookup(state, identifier, event, opts, 1)

      _ ->
        lookup(state, identifier, event, opts, 1)
    end
  end

  def route(state, _identifier, _event, _opts), do: state

  @doc false
  @spec retry(State.t(), String.t(), map(), keyword(), pos_integer()) :: State.t()
  def retry(state, identifier, event, opts, attempt), do: lookup(state, identifier, event, opts, attempt)

  defp lookup(state, identifier, event, opts, attempt) do
    fetch = Keyword.get(opts, :ticket_input_issue_fetcher, &Tracker.fetch_issue_states_by_ids/1)

    TrackerTasks.run(state, {:ticket_input_lookup, identifier}, fn -> fetch.([identifier]) end, fn
      current, {:ok, [%Issue{identifier: ^identifier} = issue]} ->
        action = action(fetched_context(current, issue, opts), issue.state)
        apply_action(current, identifier, event, opts, attempt, action, issue)

      current, {:error, reason} ->
        retry_failure(current, identifier, event, opts, attempt, reason)

      current, _missing ->
        current
    end)
  end

  defp action(context, state) do
    table = Map.fetch!(@actions, context)
    Map.get(table, DispatchPolicy.normalize_issue_state(state), table["other"])
  end

  defp fetched_context(state, issue, opts) do
    entry = running_entry(state, issue.identifier)

    if Keyword.get(opts, :ticket_input_delivery_only, false) or wake_held?(state, issue, entry),
      do: "queue_only",
      else: "ready"
  end

  defp apply_action(state, identifier, event, opts, attempt, action, issue \\ nil)
  defp apply_action(state, identifier, event, opts, attempt, "lookup", _issue), do: lookup(state, identifier, event, opts, attempt)
  defp apply_action(state, identifier, event, _opts, _attempt, "queue", _issue), do: enqueue(state, identifier, event)
  defp apply_action(state, identifier, event, _opts, _attempt, "poll", _issue), do: state |> enqueue(identifier, event) |> refresh(identifier)

  defp apply_action(state, identifier, event, opts, attempt, "rework", issue) do
    state
    |> enqueue(identifier, event)
    |> TrackerTasks.run({:ticket_input_rework, issue.id}, fn -> guarded_rework(issue, opts) end, fn
      current, :ok -> refresh(current, identifier)
      current, {:skip, _reason} -> current
      current, {:error, {:operator_hold, _label}} -> current
      current, {:error, {:stale_issue_state, _expected, "rework"}} -> refresh(current, identifier)
      current, {:error, reason} -> retry_failure(current, identifier, event, opts, attempt, reason)
    end)
  end

  defp apply_action(state, _identifier, _event, _opts, _attempt, "ignore", _issue), do: state

  defp wake_held?(state, issue, entry) do
    Issue.held?(issue) or Issue.paused?(issue) or PauseGuard.paused?(state) or state.poll_frozen == true or
      DispatchPolicy.blocked_on_decision?(issue, state.blocked_ticket_ids) or
      not DispatchPolicy.issue_routable_to_worker?(issue) or operator_hold?(state, entry)
  end

  defp operator_hold?(state, entry) when is_map(entry) do
    Map.get(entry, :operator_parked) == true or
      Map.get(entry, :paused_reason) in [:operator, :operator_pause] or
      PauseResume.current_pending_pause_reason(state, entry) in [:operator, :operator_pause]
  end

  defp operator_hold?(_state, nil), do: false

  defp running_entry(state, identifier), do: State.find_running_by_identifier(state.running, identifier)

  defp guarded_rework(issue, opts) do
    write = Keyword.get(opts, :ticket_input_state_writer, &TicketTransition.write_state/3)

    with {:ok, pr} <- ReworkGate.open_pr(issue.identifier, opts),
         {:ok, false} <- ReworkGate.approved_and_queued?(pr, opts) do
      write.(issue.id, "rework",
        writer: :comment_wake,
        expected_state: issue.state,
        identifier: issue.identifier,
        refuse_labels: MergeStateWriter.operator_hold_labels()
      )
    else
      {:ok, true} -> {:skip, :approved_and_queued}
      refused -> refused
    end
  end

  defp enqueue(state, identifier, event), do: OperatorMessages.enqueue_event_digest_item(state, identifier, [event], event)

  defp refresh(state, identifier) do
    {:reply, _receipt, state} = Lifecycle.note_queued_demand(state, [identifier])
    state
  end

  defp retry_failure(state, identifier, event, opts, attempt, reason) do
    source = "ticket input #{Map.get(event, :id) || Map.get(event, :topic)}"
    retry_event = %{ticket_input_retry: {event, opts}}
    ReworkRetries.schedule_operator_input_retry(state, identifier, source, retry_event, attempt, reason, opts)
  end
end
