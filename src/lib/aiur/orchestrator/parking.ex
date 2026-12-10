defmodule Aiur.Orchestrator.Parking do
  @moduledoc false

  alias Aiur.{Config, Issue, Signal, Tracker}
  alias Aiur.Orchestrator.{AgentTeardown, ControlLifecycle, PauseResume, State, TicketTransition, TrackerTasks}
  alias Aiur.Orchestrator.PauseResume.PauseRequest
  require Logger

  @spec clear_park_call(State.t(), [String.t()]) :: term()
  def clear_park_call(state, targets) when is_list(targets) and targets != [] do
    case Enum.split_with(Enum.map(targets, &Integer.parse/1), &match?({id, ""} when id > 0, &1)) do
      {ids, []} ->
        PauseResume.guard_control_call(state, :clear_park, targets, fn ->
          next = ids |> Enum.uniq() |> Enum.reduce(state, &queue_clear/2)
          {:reply, {:ok, :pending}, next}
        end)

      _invalid ->
        {:reply, {:error, :invalid_identifier}, state}
    end
  end

  def clear_park_call(state, _targets), do: {:reply, {:error, :invalid_identifier}, state}

  defp queue_clear({id, ""}, state) do
    identifier = Integer.to_string(id)

    issue_id =
      case State.find_running_by_identifier(state.running, identifier) do
        %{issue: %Issue{id: id}} -> id
        _ -> identifier
      end

    TrackerTasks.chain(state, {:park_issue, issue_id}, fn -> clear_tracker_park(issue_id) end, fn current, result ->
      apply_clear_result(current, issue_id, identifier, result)
    end)
  end

  defp clear_tracker_park(issue_id) do
    case Tracker.fetch_issue_states_by_ids([issue_id]) do
      {:ok, [%Issue{parked: true} = issue]} ->
        clear_parked_ticket(issue)

      {:ok, [%Issue{state: "todo"}]} ->
        # A previous clear can land even when its tracker response is lost.
        {:ok, :queued}

      {:ok, [%Issue{}]} ->
        {:ok, :already_clear}

      {:ok, []} ->
        {:error, :tracker_issue_not_found}

      {:error, _reason} = error ->
        error
    end
  end

  defp clear_parked_ticket(issue) do
    # GitHub's issue-by-number endpoint also returns pull requests.
    if pull_request_url?(issue) do
      {:error, :tracker_issue_not_found}
    else
      # Keep the park fence up until todo is durable. A failed removal can
      # then be retried without another state write.
      with :ok <- write_todo(issue),
           :ok <- TicketTransition.write_marker(issue.identifier, :remove, park_label(), writer: :parking) do
        {:ok, :cleared}
      end
    end
  end

  defp pull_request_url?(%Issue{url: url, identifier: id}) when is_binary(url) do
    String.ends_with?(URI.parse(url).path || "", "/pull/#{id}")
  end

  defp pull_request_url?(_issue), do: false

  defp write_todo(%Issue{state: "todo"}), do: :ok

  defp write_todo(issue) do
    TicketTransition.write_state(issue.identifier, "todo", writer: :parking, expected_state: issue.state || :none)
  end

  defp apply_clear_result(state, issue_id, _identifier, {:ok, outcome}) when outcome in [:cleared, :queued] do
    case state.running[issue_id] do
      %{control: %{status: :deactivated}} = entry when outcome == :cleared or :erlang.map_get(:operator_parked, entry) == true ->
        # Release the old parked entry so the queued issue goes through normal
        # dispatch admission on the next poll.
        AgentTeardown.terminate_running_issue(state, issue_id, false)

      _entry ->
        state
    end
  end

  defp apply_clear_result(state, _issue_id, _identifier, {:ok, :already_clear}), do: state

  defp apply_clear_result(state, _issue_id, identifier, {:error, reason}) do
    Logger.warning("Could not clear park marker for #{identifier}: #{inspect(reason)}")

    Signal.agent_alert("ticket.#{identifier}.agent.attention.park_clear_failed", "Could not clear park marker for #{identifier}.",
      issue: identifier,
      reason: inspect(reason),
      needs_attention: true,
      severity: "warning",
      event_source: :system
    )

    state
  end

  @spec park_agent_call(State.t(), String.t()) :: term()
  def park_agent_call(%State{} = state, issue_identifier) do
    PauseResume.guard_control_call(state, :park, issue_identifier, fn ->
      case State.find_running_by_identifier(state.running, issue_identifier) do
        %{issue: %Issue{parked: true}, control: %{status: :deactivated}, operator_parked: true} ->
          {:reply, {:ok, :already_parked}, state}

        %{issue: %Issue{} = issue, control: %{status: :paused}} = entry ->
          park_paused_entry_call(state, entry, issue)

        nil ->
          {:reply, {:error, :no_running_agent}, state}

        # A pause is admitted before the worker acknowledges it; a park sent in that
        # gap is told so, and the CLI waits for the acknowledgement.
        entry ->
          {:reply, {:error, if(PauseRequest.pending_pause_request?(state, entry), do: :pause_pending, else: :agent_not_paused)}, state}
      end
    end)
  end

  @spec running_control(State.t(), atom(), String.t(), map(), Issue.t(), function(), function()) :: term()
  def running_control(state, action, identifier, entry, issue, tracker_io, resume_reply) do
    cond do
      TrackerTasks.running?(state, {:park_issue, issue.id}) ->
        {:reply, {:error, :park_pending}, state}

      Issue.paused?(issue) ->
        tracker_io.(state, action, identifier, {:running_cleared, issue.id, Map.get(entry, :ref)}, :remove_label, [issue.identifier, pause_label()])

      Issue.parked?(issue) ->
        tracker_io.(state, action, identifier, {:running_unparked, issue.id, Map.get(entry, :ref)}, :remove_label, [issue.identifier, park_label()])

      true ->
        resume_reply.(state, action, identifier, entry)
    end
  end

  @spec running_marker_result(State.t(), atom(), String.t(), term(), term(), function(), function()) :: term()
  def running_marker_result(state, action, identifier, {:running_unparked, issue_id, ref}, :ok, put_running_entry, resume_reply) do
    case State.find_running_by_identifier(state.running, identifier) do
      %{issue: %Issue{id: ^issue_id} = issue, ref: ^ref} = entry ->
        issue = %{issue | parked: false, labels: List.delete(issue.labels, park_label())}
        entry = Map.put(entry, :issue, issue)
        resume_reply.(put_running_entry.(state, issue_id, entry), action, identifier, entry)

      _ ->
        {:reply, {:error, :no_running_agent}, state}
    end
  end

  def running_marker_result(state, _action, _identifier, {:running_unparked, _issue_id, _ref}, {:error, reason}, _put_running_entry, _resume_reply),
    do: {:reply, {:error, {:park_marker_clear_failed, reason}}, state}

  @spec resume_running_issue(State.t(), map(), function()) :: term()
  def resume_running_issue(state, entry, resume_unparked) do
    issue = Map.get(entry, :issue)

    if is_struct(issue, Issue) and Issue.parked?(issue) do
      clear_parked_issue(state, entry, issue, resume_unparked)
    else
      resume_unparked.(state, entry, issue)
    end
  end

  defp clear_parked_issue(state, entry, issue, resume_unparked) do
    if TrackerTasks.running?(state, {:park_issue, issue.id}) do
      {{:error, :park_pending}, state}
    else
      case TicketTransition.write_marker(issue.identifier, :remove, park_label(), writer: :parking) do
        :ok ->
          issue = %{issue | parked: false, labels: List.delete(issue.labels, park_label())}
          entry = Map.put(entry, :issue, issue)
          resume_unparked.(put_in(state.running[issue.id], entry), entry, issue)

        {:error, reason} ->
          {{:error, {:park_marker_clear_failed, reason}}, state}
      end
    end
  end

  @spec reconcile_deactivated(State.t(), map(), Issue.t(), function(), function()) :: State.t()
  def reconcile_deactivated(state, entry, issue, refresh, reactivate) do
    cond do
      Issue.parked?(issue) ->
        refresh.(state, issue, confirm_operator_park_label(entry))

      TrackerTasks.running?(state, {:park_issue, issue.id}) ->
        refresh.(state, issue, entry)

      Map.get(entry, :operator_parked) == true and Map.get(entry, :operator_parked_label_confirmed) != true ->
        # The park write is asynchronous. A poll can still return an older issue
        # snapshot before the label lands, so keep the local fence until a poll
        # has observed the durable marker and a later poll observes its removal.
        refresh.(state, issue, entry)

      true ->
        # The tracker label was confirmed on an earlier poll and is now gone,
        # or this entry was deactivated for another reason.
        reactivate.(state, clear_operator_park_fence(entry), issue)
    end
  end

  defp confirm_operator_park_label(%{operator_parked: true} = entry),
    do: Map.put(entry, :operator_parked_label_confirmed, true)

  defp confirm_operator_park_label(entry), do: entry

  defp clear_operator_park_fence(entry),
    do: entry |> Map.delete(:operator_parked) |> Map.delete(:operator_parked_label_confirmed)

  @spec clear_and_resume_queued_issue(State.t(), Issue.t(), function(), function()) :: term()
  def clear_and_resume_queued_issue(state, issue, clear_pause, refresh) do
    case clear_pause.(state, issue) do
      {:ok, state, %Issue{} = cleared} -> resume_queued_issue(state, cleared, Issue.parked?(issue), refresh)
      {:error, reason} -> {{:error, {:pause_override_clear_failed, reason}}, state}
    end
  end

  defp resume_queued_issue(state, issue, true, refresh) do
    case TicketTransition.write_marker(issue.identifier, :remove, park_label(), writer: :parking) do
      :ok ->
        issue = %{issue | parked: false, labels: List.delete(issue.labels, park_label())}
        refresh.(put_in(state.last_polled_issues[issue.id], issue), issue)

      {:error, reason} ->
        {{:error, {:park_marker_clear_failed, reason}}, state}
    end
  end

  defp resume_queued_issue(state, issue, false, refresh), do: refresh.(state, issue)

  defp park_paused_entry_call(state, entry, issue) do
    cond do
      match?(%{action: :resume}, ControlLifecycle.current_pending(state.control_lifecycle, issue.id)) ->
        {:reply, {:error, :resume_pending}, state}

      Issue.parked?(issue) ->
        {:reply, {:ok, :already_parked}, park_paused_entry(state, issue)}

      true ->
        queue_park(state, entry, issue)
    end
  end

  defp queue_park(state, entry, issue) do
    state =
      TrackerTasks.chain(state, {:park_issue, issue.id}, fn -> TicketTransition.write_marker(issue.identifier, :add, park_label(), writer: :parking) end, fn current, result ->
        apply_park_result(current, entry, issue, result)
      end)

    {:reply, {:ok, :pending}, state}
  end

  @doc false
  @spec apply_park_result(State.t(), map(), Issue.t(), term()) :: State.t()
  def apply_park_result(current, _entry, issue, result) do
    case {Map.get(current.running, issue.id), result} do
      {%{control: %{status: :paused}, issue: %Issue{} = latest_issue}, :ok} ->
        # The park marker is ticket-scoped. A resume/replacement may have
        # changed the runner while the tracker write was in flight; once the
        # marker lands, apply it to the current paused entry so it cannot keep
        # reserving capacity indefinitely.
        park_paused_entry(current, latest_issue)

      {_latest, {:error, reason}} ->
        Logger.warning("Could not park #{issue.identifier}: #{inspect(reason)}")

        Signal.agent_alert("ticket.#{issue.identifier}.agent.attention.park_failed", "Could not park #{issue.identifier}; its paused reservation remains held.",
          issue: issue.identifier,
          reason: "The parked marker could not be written: #{inspect(reason)}",
          needs_attention: true,
          severity: "warning",
          event_source: :system
        )

        current

      _ ->
        current
    end
  end

  defp park_paused_entry(state, issue) do
    parked_issue = %{issue | parked: true, labels: Enum.uniq([park_label() | issue.labels])}

    state =
      state
      |> put_in([Access.key(:running), issue.id, Access.key(:issue)], parked_issue)
      |> update_in([Access.key(:running), issue.id], fn entry ->
        entry
        |> Map.put(:operator_parked, true)
        |> Map.delete(:operator_parked_label_confirmed)
      end)

    AgentTeardown.deactivate_running_issue(state, issue.id)
  end

  defp pause_label, do: "#{Config.settings!().tracker.github.label_prefix}:paused"
  defp park_label, do: "#{Config.settings!().tracker.github.label_prefix}:parked"
end
