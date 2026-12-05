defmodule Aiur.Orchestrator.StatusReport.HumanWait do
  @moduledoc false
  # Tracks waiting-for-human episodes and their overdue/resolved alerts.

  require Logger

  alias Aiur.{AlertFeed, Config, Fs}
  alias Aiur.Config.Paths
  alias Aiur.Orchestrator.{DispatchPolicy, SnapshotProjection, State, StatusReport, TrackerTasks}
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
      fn -> SnapshotProjection.run(project, fn -> {:ok, waiting_identifiers(state), running_wait_inputs(state), checkpoint_io(state)} end) end,
      fn current, result -> apply_projection(current, result, cycle, now) end
    )
  end

  @doc false
  @spec sync_waiting_for_human_episodes(State.t(), DateTime.t(), Path.t() | nil) :: State.t()
  def sync_waiting_for_human_episodes(%State{} = state, %DateTime{} = now, checkpoint \\ nil) do
    stored = read_checkpoint(checkpoint)
    next = track_waiting_for_human_episodes(state, waiting_identifiers(state), now, stored)
    write_checkpoint(checkpoint, stored, declared_episodes(next))
    next
  end

  # Checkpoint file I/O stays off the orchestrator process (#8061): the fetch fn reads, a task writes.
  defp checkpoint_io(state) do
    path = checkpoint_path(state)
    %{stored: read_checkpoint(path), path: path, write: &write_checkpoint/3}
  end

  defp waiting_identifiers(state) do
    human_waits =
      for status <- AgentStatuses.agent_statuses(state), human_wait?(status), into: %{} do
        {status.identifier, :human}
      end

    Enum.reduce(state.last_polled_issues, human_waits, fn
      {_id, %{lifecycle_status: "deferred", identifier: identifier} = issue}, waits when is_binary(identifier) ->
        case declared_wait_kind(issue, state) do
          nil -> waits
          reason -> Map.put(waits, identifier, reason)
        end

      _issue, waits ->
        waits
    end)
  end

  defp declared_wait_kind(issue, state) do
    cond do
      match?(%MapSet{}, state.blocked_ticket_ids) and DispatchPolicy.blocked_on_decision?(issue, state.blocked_ticket_ids) -> :blocked_on_decision
      DispatchPolicy.issue_held_by_dependency?(issue, DispatchPolicy.terminal_state_set()) -> :dependency
      true -> nil
    end
  end

  # A completed poll may have replaced the candidates while the read was in flight.
  @doc false
  @spec apply_projection(State.t(), term(), non_neg_integer(), DateTime.t()) :: State.t()
  def apply_projection(%State{poll_cycles_completed: current} = state, _result, cycle, _now) when current != cycle,
    do: schedule(state, DateTime.utc_now())

  def apply_projection(state, {:ok, identifiers, running, io}, _cycle, now) do
    if running == running_wait_inputs(state) do
      next = track_waiting_for_human_episodes(state, identifiers, now, io.stored)
      write_off_process(io, declared_episodes(next))
      if next.waiting_for_human_episodes != state.waiting_for_human_episodes, do: StatusReport.notify_dashboard(next)
      next
    else
      schedule(state, DateTime.utc_now())
    end
  end

  def apply_projection(state, {:error, reason}, cycle, _now) do
    Logger.warning("Human-wait projection failed for project #{inspect(Context.current_id())} at poll #{cycle}: #{inspect(reason)}")
    state
  end

  defp running_wait_inputs(state) do
    Map.new(state.running, fn {id, entry} ->
      tracker_state = get_in(entry, [:issue, Access.key(:state)])
      {id, {entry[:ref], entry[:paused_reason], RowFacts.startup_work_state(entry), tracker_state}}
    end)
  end

  defp write_off_process(%{path: nil}, _episodes), do: :ok
  defp write_off_process(%{stored: episodes}, episodes), do: :ok

  defp write_off_process(%{path: path, stored: stored, write: write}, episodes) do
    _ = Task.Supervisor.start_child(Aiur.TaskSupervisor, fn -> write.(path, stored, episodes) end)
    :ok
  end

  defp declared_episodes(%State{waiting_for_human_episodes: episodes}),
    do: Map.reject(episodes, fn {_identifier, episode} -> episode.kind == :human end)

  defp track_waiting_for_human_episodes(%State{} = state, current, now, stored) do
    declared_after = declared_alert_after_seconds()
    previous = Map.merge(stored, state.waiting_for_human_episodes)

    Enum.each(previous, fn {identifier, episode} ->
      if not Map.has_key?(current, identifier) and episode.alerted?,
        do: emit_waiting_for_human_resolution(identifier)
    end)

    episodes =
      Enum.reduce(current, %{}, fn {identifier, kind}, acc ->
        episode =
          case Map.get(previous, identifier) do
            %{kind: ^kind} = episode -> episode
            %{since: _, alerted?: _} = episode when kind == :human and not is_map_key(episode, :kind) -> Map.put(episode, :kind, kind)
            _new_episode -> %{since: now, alerted?: false, kind: kind}
          end

        elapsed = DateTime.diff(now, episode.since, :second)

        episode =
          if not episode.alerted? and alert_due?(kind, episode.since, now, declared_after) do
            maybe_emit_waiting_for_human_alert(identifier, kind, elapsed)
            %{episode | alerted?: true}
          else
            episode
          end

        Map.put(acc, identifier, episode)
      end)

    %{state | waiting_for_human_episodes: episodes}
  end

  defp checkpoint_path(%State{snapshot_ready?: true}) do
    with false <- Application.get_env(:aiur, :env) == :test,
         {:ok, root} <- Paths.runtime_state_dir() do
      Path.join(root, Paths.project_name() <> "-declared-waits.json")
    else
      _unavailable -> nil
    end
  end

  defp checkpoint_path(_state), do: nil

  defp read_checkpoint(nil), do: %{}

  defp read_checkpoint(path) do
    with {:ok, body} <- File.read(path),
         {:ok, entries} when is_map(entries) <- Jason.decode(body) do
      for {id, %{"since" => timestamp, "alerted?" => alerted?, "kind" => kind}} <- entries,
          is_binary(timestamp),
          is_boolean(alerted?),
          kind in ["dependency", "blocked_on_decision"],
          {:ok, since, _offset} <- [DateTime.from_iso8601(timestamp)],
          into: %{} do
        {id, %{since: since, alerted?: alerted?, kind: String.to_existing_atom(kind)}}
      end
    else
      _unavailable -> %{}
    end
  end

  defp write_checkpoint(nil, _stored, _episodes), do: :ok
  defp write_checkpoint(_path, episodes, episodes), do: :ok

  defp write_checkpoint(path, _stored, episodes) do
    with :ok <- File.mkdir_p(Path.dirname(path)),
         :ok <- Fs.atomic_write(path, Jason.encode!(episodes), mode: 0o600, fsync: true) do
      :ok
    else
      {:error, reason} -> Logger.warning("Could not checkpoint declared waits: #{inspect(reason)}")
    end
  end

  @doc false
  @spec waiting_for_human_alert_due?(DateTime.t(), DateTime.t()) :: boolean()
  def waiting_for_human_alert_due?(%DateTime{} = since, %DateTime{} = now) do
    DateTime.diff(now, since, :second) >= @waiting_for_human_alert_after_seconds
  end

  defp alert_due?(:human, since, now, _declared_after), do: waiting_for_human_alert_due?(since, now)
  defp alert_due?(_declared_wait, since, now, declared_after), do: DateTime.diff(now, since, :second) >= declared_after

  defp declared_alert_after_seconds do
    case Config.settings() do
      {:ok, settings} -> settings.agent.declared_wait_alert_after_seconds
      _unavailable -> 86_400
    end
  end

  defp human_wait?(%{waiting_reason: :waiting_for_human} = status) do
    (is_integer(status.open_decision_count) and status.open_decision_count > 0) or
      status.pause_reason in [:agent_pause_request, :input_required]
  end

  defp human_wait?(_status), do: false

  defp emit_waiting_for_human_resolution(identifier) do
    Signal.alert("ticket.#{identifier}.agent.attention.waiting_for_human.resolved",
      issue: identifier,
      reason: "Ticket's wait has cleared.",
      needs_attention: false,
      severity: "info",
      central: true
    )
  end

  defp maybe_emit_waiting_for_human_alert(identifier, kind, runtime_seconds)
       when is_binary(identifier) and is_integer(runtime_seconds) do
    topic = "ticket.#{identifier}.agent.attention.waiting_for_human"

    unless AlertFeed.active_ticket_attention?(topic) do
      Signal.alert(topic,
        issue: identifier,
        reason: wait_message(kind, div(runtime_seconds, 60)),
        needs_attention: true,
        severity: "warning",
        central: true
      )
    end
  end

  defp wait_message(:dependency, minutes), do: "Ticket has been deferred on a prerequisite for #{minutes}m. Check the blocking ticket."
  defp wait_message(:blocked_on_decision, minutes), do: "Ticket has been deferred on a blocking Command for #{minutes}m. Check the open Command."
  defp wait_message(:human, minutes), do: "Agent has been waiting for Executor input for #{minutes}m; answer the blocking question or resume the agent."
end
