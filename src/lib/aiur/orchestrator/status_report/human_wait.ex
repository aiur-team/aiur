defmodule Aiur.Orchestrator.StatusReport.HumanWait do
  @moduledoc false
  # Tracks waiting-for-human episodes and their overdue/resolved alerts.

  require Logger

  alias Aiur.AlertFeed
  alias Aiur.Orchestrator.{SnapshotProjection, State, StatusReport, TrackerTasks}
  alias Aiur.Orchestrator.StatusReport.AgentStatuses
  alias Aiur.Orchestrator.StatusReport.RowFacts
  alias Aiur.Project.Context
  alias Aiur.Signal

  @waiting_for_human_alert_after_seconds 600

  @doc false
  @spec schedule(State.t(), DateTime.t()) :: State.t()
  def schedule(state, now) do
    if TrackerTasks.owner?(state) and not TrackerTasks.running?(state, :human_wait_projection),
      do: start_projection(state, now),
      else: state
  end

  defp start_projection(state, now) do
    project = Context.current()
    cycle = state.poll_cycles_completed

    TrackerTasks.start(
      state,
      :human_wait_projection,
      fn -> SnapshotProjection.run(project, fn -> {:ok, waiting_identifiers(state), running_wait_inputs(state)} end) end,
      fn current, result -> apply_projection(current, result, cycle, now) end
    )
  end

  @doc false
  @spec sync_waiting_for_human_episodes(State.t(), DateTime.t()) :: State.t()
  def sync_waiting_for_human_episodes(%State{} = state, %DateTime{} = now) do
    track_waiting_for_human_episodes(state, waiting_identifiers(state), now)
  end

  defp waiting_identifiers(state) do
    state
    |> AgentStatuses.agent_statuses()
    |> Enum.filter(&human_wait_alert_candidate?/1)
    |> MapSet.new(& &1.identifier)
  end

  # A completed poll may have replaced the candidates while the read was in flight.
  defp apply_projection(%State{poll_cycles_completed: current} = state, _result, cycle, _now) when current != cycle,
    do: schedule(state, DateTime.utc_now())

  defp apply_projection(state, {:ok, identifiers, running}, _cycle, now) do
    if running == running_wait_inputs(state) do
      next = track_waiting_for_human_episodes(state, identifiers, now)
      if next.waiting_for_human_episodes != state.waiting_for_human_episodes, do: StatusReport.notify_dashboard(next)
      next
    else
      schedule(state, DateTime.utc_now())
    end
  end

  defp apply_projection(state, {:error, reason}, cycle, _now) do
    Logger.warning("Human-wait projection failed for project #{inspect(Context.current_id())} at poll #{cycle}: #{inspect(reason)}")
    state
  end

  defp running_wait_inputs(state) do
    Map.new(state.running, fn {id, entry} ->
      tracker_state = get_in(entry, [:issue, Access.key(:state)])
      {id, {entry[:ref], entry[:paused_reason], RowFacts.startup_work_state(entry), tracker_state}}
    end)
  end

  defp track_waiting_for_human_episodes(%State{} = state, current, now) do
    Enum.each(state.waiting_for_human_episodes, fn {identifier, episode} ->
      if not MapSet.member?(current, identifier) and episode.alerted?,
        do: emit_waiting_for_human_resolution(identifier)
    end)

    episodes =
      Enum.reduce(current, %{}, fn identifier, acc ->
        episode = Map.get(state.waiting_for_human_episodes, identifier, %{since: now, alerted?: false})
        elapsed = DateTime.diff(now, episode.since, :second)

        episode =
          if waiting_for_human_alert_due?(episode.since, now) and not episode.alerted? do
            maybe_emit_waiting_for_human_alert(identifier, elapsed)
            %{episode | alerted?: true}
          else
            episode
          end

        Map.put(acc, identifier, episode)
      end)

    %{state | waiting_for_human_episodes: episodes}
  end

  @doc false
  @spec waiting_for_human_alert_due?(DateTime.t(), DateTime.t()) :: boolean()
  def waiting_for_human_alert_due?(%DateTime{} = since, %DateTime{} = now) do
    DateTime.diff(now, since, :second) >= @waiting_for_human_alert_after_seconds
  end

  defp human_wait_alert_candidate?(%{waiting_reason: :waiting_for_human} = status) do
    (is_integer(status.open_decision_count) and status.open_decision_count > 0) or
      status.pause_reason in [:agent_pause_request, :input_required]
  end

  defp human_wait_alert_candidate?(_status), do: false

  defp emit_waiting_for_human_resolution(identifier) do
    Signal.alert("ticket.#{identifier}.agent.attention.waiting_for_human.resolved",
      issue: identifier,
      reason: "Agent is no longer waiting for Executor input.",
      needs_attention: false,
      severity: "info",
      central: true
    )
  end

  defp maybe_emit_waiting_for_human_alert(identifier, runtime_seconds)
       when is_binary(identifier) and is_integer(runtime_seconds) do
    topic = "ticket.#{identifier}.agent.attention.waiting_for_human"

    unless AlertFeed.active_ticket_attention?(topic) do
      Signal.alert(topic,
        issue: identifier,
        reason: "Agent has been waiting for Executor input for #{div(runtime_seconds, 60)}m; answer the blocking question or resume the agent.",
        needs_attention: true,
        severity: "warning",
        central: true
      )
    end
  end
end
