defmodule Aiur.Orchestrator.OperatorMessages.CommandWake do
  @moduledoc false

  alias Aiur.{Issue, SecretRedactor, Signal, Tracker}
  alias Aiur.Orchestrator.{DispatchPolicy, Lifecycle, MergeStateWriter, PauseGuard, State, TicketTransition, TrackerTasks}

  @spec schedule(State.t(), String.t(), map(), term()) :: State.t()
  def schedule(state, identifier, %{decision_id: decision_id}, {:ok, %{item: %{status: :pending, id: item_id}}})
      when is_binary(decision_id) do
    entry = State.find_running_by_identifier(state.running, identifier)
    issue = (entry && entry[:issue]) || Enum.find(Map.values(state.last_polled_issues), &(&1.identifier == identifier))
    id = if issue, do: issue.id, else: identifier
    held? = PauseGuard.paused?(state) or (is_map(entry) and entry[:operator_parked] == true)

    live? = live_worker?(entry)

    if live? and not parked_state?(issue) do
      state
    else
      TrackerTasks.run(state, {:command_wake, id}, fn -> wake(id, identifier, live?, held?) end, fn current, result ->
        finish(current, identifier, decision_id, item_id, result)
      end)
    end
  end

  def schedule(state, _identifier, _correlation, _result), do: state

  @spec live_worker?(map() | nil) :: boolean()
  def live_worker?(entry), do: State.live_worker?(entry) and not State.deactivated_running_entry?(entry)

  defp parked_state?(%Issue{state: state}), do: DispatchPolicy.state_slug(state) in ["ci-wait", "human-review"]
  defp parked_state?(_issue), do: false

  defp wake(id, identifier, live?, held?) do
    case Tracker.fetch_issue_states_by_ids([id]) do
      {:ok, [%Issue{} = issue]} -> apply_policy(issue, identifier, live?, held?)
      {:ok, _issues} -> {:error, :tracker_issue_not_found}
      {:error, reason} -> {:error, {:tracker_refresh_failed, reason}}
    end
  end

  defp apply_policy(issue, identifier, live?, held?) do
    if Issue.identifier_matches?(issue.id, issue.identifier, identifier),
      do: route(issue, live?, held?),
      else: {:error, :tracker_issue_not_found}
  end

  defp route(issue, live?, held?) do
    state = DispatchPolicy.state_slug(issue.state) || ""
    held? = held? or Issue.paused?(issue) or Issue.parked?(issue)
    executable = Application.app_dir(:aiur, "priv/command-delivery-policy")

    case System.cmd(executable, [state, to_string(live?), to_string(held?)]) do
      {"rework\n", 0} -> write_rework(issue)
      {"refresh\n", 0} -> :refresh
      {"queue\n", 0} -> :queued
      {_output, status} -> {:error, {:command_wake_policy_failed, status}}
    end
  end

  defp write_rework(issue) do
    case TicketTransition.write_state(issue.id, "rework",
           writer: :command_wake,
           expected_state: issue.state,
           identifier: issue.identifier,
           refuse_labels: MergeStateWriter.operator_hold_labels()
         ) do
      :ok -> :refresh
      {:error, {:stale_issue_state, _expected, "rework"}} -> :refresh
      {:error, reason} -> {:error, {:rework_transition_failed, reason}}
    end
  end

  defp finish(state, identifier, _decision_id, _item_id, :refresh) do
    {:reply, _receipt, next} = Lifecycle.note_queued_demand(state, [identifier])
    next
  end

  defp finish(state, identifier, decision_id, item_id, {:error, reason}) do
    detail = SecretRedactor.safe_inspect(reason, 500)

    Signal.agent_alert("ticket.#{identifier}.agent.attention.command_wake_refused", "Queued Command answer could not wake ticket #{identifier}",
      issue: identifier,
      reason: "Command #{decision_id} queue item #{item_id}: #{detail}",
      needs_attention: true,
      severity: "warning",
      durable: true,
      event_source: :system
    )

    state
  end

  defp finish(state, _identifier, _decision_id, _item_id, :queued), do: state
end
