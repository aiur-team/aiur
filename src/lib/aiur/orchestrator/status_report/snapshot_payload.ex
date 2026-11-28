defmodule Aiur.Orchestrator.StatusReport.SnapshotPayload do
  @moduledoc false
  # Builds the dashboard/CLI snapshot payload from one state copy.

  import Aiur.Orchestrator.StatusReport.AgentStatuses,
    only: [idle_evidence: 6, idle_evidence_waiting_reason: 2]

  import Aiur.Orchestrator.StatusReport.Progress,
    only: [activity_by_identity: 0, activity_stage: 2, progress_facts: 2, ticket_progress: 3]

  import Aiur.Orchestrator.StatusReport.RowFacts

  alias Aiur.BuildQueue.Hints
  alias Aiur.CodingAgent
  alias Aiur.Config.SettingsSnapshot
  alias Aiur.Issue
  alias Aiur.Listener.Scheduler
  alias Aiur.Orchestrator.CapacityBinding
  alias Aiur.Orchestrator.Dispatcher
  alias Aiur.Orchestrator.DispatchPolicy
  alias Aiur.Orchestrator.OperatorMessages, as: OM
  alias Aiur.Orchestrator.PausedReservationAttention
  alias Aiur.Orchestrator.PauseGuard
  alias Aiur.Orchestrator.Slots
  alias Aiur.Orchestrator.State
  alias Aiur.Orchestrator.StatusObservation
  alias Aiur.Orchestrator.WaitingReason
  alias Aiur.PollCadence
  alias Aiur.Tmux.Socket
  alias Aiur.Workspace.Ownership.Retention

  @doc false
  @spec snapshot_payload(State.t()) :: map()
  def snapshot_payload(%State{} = state) do
    CodingAgent.with_snapshot(fn -> SettingsSnapshot.run(fn -> do_snapshot_payload(state) end) end)
  end

  defp do_snapshot_payload(state) do
    now = DateTime.utc_now()
    now_ms = System.monotonic_time(:millisecond)
    stall_timeout_seconds = stall_timeout_seconds()
    activity_by_identity = activity_by_identity()
    # Resolve every row from one batch; per-row reads multiply snapshot RPC work by ticket count.
    decision_counts = snapshot_decision_counts(state)

    running =
      Enum.map(
        state.running,
        &running_snapshot(
          state,
          &1,
          now,
          stall_timeout_seconds,
          activity_by_identity,
          decision_counts
        )
      )

    retrying =
      Enum.map(
        state.retry_attempts,
        &retry_snapshot(state, &1, now_ms, activity_by_identity, decision_counts)
      )

    idle = idle_snapshot(state, now_ms, activity_by_identity, decision_counts)
    capacity = Slots.max_concurrent_agent_status(state)

    %{
      ci_wait:
        state.ci_lifecycle
        |> Map.get(:poll_cache, %{})
        |> Enum.filter(fn {_target, ci} -> ci[:tracker_state] in ["ci-wait", "human-review"] end)
        |> Enum.map(fn {target, ci} ->
          ci
          |> Map.put(:identifier, target)
          |> Map.put(:observed_at_ms, get_in(state.ci_lifecycle, [:ci_observed_at_ms, target]))
        end),
      rework_attempts:
        Enum.map(state.rework_attempts, fn {{issue_id, head_sha}, count} ->
          %{issue_id: issue_id, head_sha: head_sha, count: count}
        end),
      running: running,
      retrying: retrying,
      idle: idle,
      # Build CLI rows on demand on the reader, not on every publish (#1837).
      agent_totals: state.agent_totals,
      capacity: capacity,
      paused_reservations: paused_reservations(Map.get(capacity, :paused_reservations, []), now),
      reserved_paused_age_seconds: reserved_paused_age_seconds(state),
      stalled_lists: stalled_queue_lists(state, DateTime.to_unix(now, :millisecond)),
      capacity_hold: capacity_hold_payload(state, now_ms),
      dispatch_hold: dispatch_hold_payload(state, now_ms),
      orphaned_agent_reap_count: state.orphaned_agent_reap_count,
      globally_paused: PauseGuard.paused?(state),
      global_pause: %{
        globally_paused: PauseGuard.paused?(state),
        paused_at: Map.get(state.global_pause, :paused_at),
        source: Map.get(state.global_pause, :source)
      },
      rate_limits: Map.get(state, :agent_rate_limits),
      polling: %{
        last_dispatch_poll_age_ms: dispatch_poll_age_ms(state.last_dispatch_poll_at_ms, now_ms),
        checking?: state.poll_check_in_progress == true,
        next_poll_in_ms: next_poll_in_ms(state.next_poll_due_at_ms, now_ms),
        poll_interval_ms: state.poll_interval_ms,
        effective_interval_ms: state.effective_poll_interval_ms || state.poll_interval_ms,
        idle_backoff: state.idle_poll_backoff,
        tracker_snapshot_fresh?: state.candidate_snapshot_fresh?,
        class_intervals: PollCadence.effective_intervals()
      },
      dispatch_cycle: %{
        started_at_ms: state.dispatch_cycle_started_at_ms,
        last_completed_at_ms: state.last_dispatch_cycle_completed_at_ms,
        stalled?: state.dispatch_cycle_stalled?,
        stage: state.dispatch_cycle_stage
      }
    }
    |> StatusObservation.attach(state, now)
  end

  defp paused_reservations(entries, now) do
    oldest_age_seconds =
      case Enum.min_by(entries, &DateTime.to_unix/1, fn -> nil end) do
        %DateTime{} = paused_at -> max(DateTime.diff(now, paused_at, :second), 0)
        nil -> nil
      end

    %{count: length(entries), oldest_age_seconds: oldest_age_seconds}
  end

  @doc false
  @spec reserved_paused_age_seconds(State.t()) :: non_neg_integer() | nil
  def reserved_paused_age_seconds(state) do
    entries = State.reserved_paused_entries(state.running)
    PausedReservationAttention.oldest_age_seconds(entries)
  end

  defp dispatch_poll_age_ms(last_ms, now_ms) when is_integer(last_ms),
    do: max(now_ms - last_ms, 0)

  defp dispatch_poll_age_ms(_last_ms, _now_ms), do: nil

  defp snapshot_decision_counts(state) do
    running = Enum.map(state.running, fn {_issue_id, entry} -> Map.get(entry, :identifier) end)

    retrying =
      Enum.map(state.retry_attempts, fn {_issue_id, retry} -> Map.get(retry, :identifier) end)

    idle =
      visible_polled_issues(state)
      |> Map.values()
      |> Enum.map(&(Map.get(&1, :identifier) || Map.get(&1, :id)))

    open_decision_counts(running ++ retrying ++ idle)
  end

  defp capacity_hold_payload(%State{} = state, now_ms) do
    case state.capacity_hold do
      %{signal: signal, measured: measured, threshold: threshold, held_since_ms: held_since_ms} =
          hold ->
        %{
          held?: true,
          signal: signal,
          measured: measured,
          detail: Map.get(hold, :detail),
          threshold: threshold,
          held_for_seconds: max(div(now_ms - held_since_ms, 1_000), 0),
          # How long the hold has lasted and how old its measurement is are
          # different quantities: a hold extended without a fresh probe keeps
          # ageing while `held_for_seconds` grows too, and only this one says
          # whether the figure beside it still describes the host (#2527).
          sample_age_seconds: CapacityBinding.sample_age_seconds(hold)
        }

      _other ->
        %{
          held?: false,
          signal: nil,
          measured: nil,
          detail: nil,
          threshold: nil,
          held_for_seconds: 0,
          sample_age_seconds: nil
        }
    end
  end

  defp dispatch_hold_payload(state, now_ms), do: Slots.dispatch_hold_status(state, now_ms)

  defp stalled_queue_lists(state, now_ms) do
    if Slots.available_slots(state) > 0 do
      sets = Hints.sets() || %{}

      for set <- Map.get(sets, :sets, []), set.kind == :list, set.unfinished and not set.started and not set.active, now_ms - set.created_at_ms >= 3_600_000, do: %{id: set.id, name: set.name}
    else
      []
    end
  end

  defp running_snapshot(
         %State{} = state,
         {issue_id, metadata},
         now,
         stall_timeout_seconds,
         activity_by_identity,
         decision_counts
       ) do
    capabilities = OM.issue_control_capabilities(state, metadata.identifier, metadata)
    work_state = startup_work_state(metadata)
    pause_reason = Map.get(metadata, :paused_reason)
    started_at = Map.get(metadata, :started_at)
    stale_for_seconds = stale_for_seconds(metadata, now)

    {open_decision_count, open_decision_count_health} =
      Map.get(decision_counts, metadata.identifier, {0, :unavailable})

    waiting_reason =
      WaitingReason.for_running(%{
        tracker_state: metadata.issue.state,
        workspace_retained?: not is_nil(Retention.for_ticket(metadata.identifier)),
        pause_reason: pause_reason,
        work_state: work_state,
        open_decision_count: open_decision_count,
        stale_for_seconds: stale_for_seconds,
        stall_timeout_seconds: stall_timeout_seconds
      })

    %{
      issue_id: issue_id,
      adopted_from: Map.get(metadata, :adopted_from),
      identifier: metadata.identifier,
      tracker_identity: Issue.tracker_identity(metadata.issue),
      state: metadata.issue.state,
      tag: State.issue_tag(metadata.issue),
      title: Map.get(metadata.issue, :title),
      url: Map.get(metadata.issue, :url),
      worker_host: Map.get(metadata, :worker_host),
      workspace_path: Map.get(metadata, :workspace_path),
      session_id: Map.get(metadata, :session_id),
      repl_attach_command: Socket.attach_command(metadata),
      live_conversation: Map.get(metadata, :live_conversation),
      codex_app_server_pid: Map.get(metadata, :codex_app_server_pid),
      provider_pid: metadata[:codex_app_server_pid] || metadata[:repl_os_pid] || metadata[:headless_os_pid],
      agent_input_tokens: Map.get(metadata, :agent_input_tokens, 0),
      agent_output_tokens: Map.get(metadata, :agent_output_tokens, 0),
      agent_total_tokens: Map.get(metadata, :agent_total_tokens, 0),
      context_usage: Map.get(metadata, :context_usage),
      telemetry_attempt_id: Map.get(metadata, :telemetry_attempt_id),
      usage_limit_reset_at: Map.get(metadata, :usage_limit_reset_at),
      turn_count: Map.get(metadata, :turn_count, 0),
      turn_count_observed?: Map.has_key?(metadata, :turn_count),
      started_at: started_at,
      last_codex_timestamp: Map.get(metadata, :last_codex_timestamp),
      last_codex_message: Map.get(metadata, :last_codex_message),
      last_codex_event: Map.get(metadata, :last_codex_event),
      native_hold: Map.get(metadata, :native_hold),
      work_state: work_state,
      pause_reason: pause_reason,
      tracker_paused: Issue.paused?(metadata.issue),
      executor_owner: Issue.executor_owner(metadata.issue),
      queue_depth: capabilities.queue_depth,
      pending_operator_messages: OM.pending_operator_messages_for_issue(state, metadata.identifier),
      control: capabilities,
      listener: listener_view(metadata, capabilities, now),
      runtime_seconds: State.running_seconds(started_at, now),
      stale_for_seconds: stale_for_seconds,
      waiting_reason: waiting_reason,
      blocked_by: known_blocked_by(metadata.issue),
      open_decision_count: open_decision_count,
      open_decision_count_health: open_decision_count_health,
      priority: Map.get(metadata.issue, :priority),
      activity_stage: activity_stage(Issue.tracker_identity(metadata.issue), activity_by_identity),
      progress: ticket_progress(Issue.tracker_identity(metadata.issue), activity_by_identity, phase_for_state(metadata.issue.state)),
      ci_result: cached_ci_result(state, metadata.identifier),
      capacity_reason: capacity_choice(metadata)
    }
    |> Map.merge(progress_facts(Issue.tracker_identity(metadata.issue), activity_by_identity))
    |> Map.merge(running_execution_facts(metadata))
    |> WaitingReason.attach(state, metadata)
  end

  defp phase_for_state(state) when state in ["ci-wait"], do: "ci"
  defp phase_for_state(state) when state in ["human-review"], do: "review"
  defp phase_for_state(state) when state in ["merging"], do: "merge"
  defp phase_for_state(state) when state in ["todo"], do: "plan"
  defp phase_for_state(_state), do: "work"

  defp listener_view(metadata, capabilities, now) do
    case Map.get(metadata, :listener_effective) do
      %{} = view -> Map.merge(view, Map.merge(capabilities.listener, %{routing: Scheduler.routing(), observed_at: now, status: capabilities.status}))
      _missing -> :unavailable
    end
  end

  defp retry_snapshot(
         %State{} = state,
         {issue_id, %{attempt: attempt, due_at_ms: due_at_ms} = retry},
         now_ms,
         activity_by_identity,
         decision_counts
       ) do
    identifier = Map.get(retry, :identifier)
    issue = Map.get(visible_polled_issues(state), issue_id)
    tracker_identity = retry_snapshot_tracker_identity(retry, issue)

    {open_decision_count, open_decision_count_health} =
      Map.get(decision_counts, identifier, {0, :unavailable})

    %{
      issue_id: issue_id,
      attempt: attempt,
      due_in_ms: max(0, due_at_ms - now_ms),
      identifier: identifier,
      tracker_identity: tracker_identity,
      state: issue && issue.state,
      tag: issue && State.issue_tag(issue),
      title: issue && issue.title,
      url: issue && issue.url,
      error: Map.get(retry, :error),
      last_failure_at: Map.get(retry, :last_failure_at),
      work_state: :retrying,
      worker_host: Map.get(retry, :worker_host),
      workspace_path: Map.get(retry, :workspace_path),
      waiting_reason: WaitingReason.for_retry(),
      blocked_by: known_blocked_by(issue),
      open_decision_count: open_decision_count,
      open_decision_count_health: open_decision_count_health,
      priority: Map.get(issue || %{}, :priority) || Map.get(retry, :priority),
      activity_stage: activity_stage(tracker_identity, activity_by_identity),
      ci_result: cached_ci_result(state, identifier)
    }
    |> Map.merge(progress_facts(tracker_identity, activity_by_identity))
    |> Map.merge(issue_execution_facts(issue))
    |> WaitingReason.attach(state)
  end

  defp idle_snapshot(%State{} = state, now_ms, activity_by_identity, decision_counts) do
    terminal_states = DispatchPolicy.terminal_state_set()
    running_issue_ids = MapSet.new(Map.keys(state.running))

    # Also exclude issues already shown in the retry-backoff bucket — they're
    # tracker-active (still in `last_polled_issues`) but not in `running`,
    # so without this they'd double up as a contradictory second row here.
    retrying_issue_ids = MapSet.new(Map.keys(state.retry_attempts))

    excluded_issue_ids = MapSet.union(running_issue_ids, retrying_issue_ids)

    idle_issues =
      visible_polled_issues(state)
      |> Enum.reject(fn {issue_id, _issue} -> MapSet.member?(excluded_issue_ids, issue_id) end)

    # One durable-store read for the whole board, not one per idle ticket.
    latch_statuses =
      Dispatcher.dispatch_latch_statuses(state, Enum.map(idle_issues, fn {id, _} -> id end))

    Enum.map(idle_issues, fn {_issue_id, issue} ->
      idle_issue_snapshot(
        state,
        issue,
        now_ms,
        latch_statuses,
        activity_by_identity,
        decision_counts,
        terminal_states
      )
    end)
  end

  defp idle_issue_snapshot(
         %State{} = state,
         %Issue{} = issue,
         now_ms,
         latch_statuses,
         activity_by_identity,
         decision_counts,
         terminal_states
       ) do
    identifier = issue.identifier || issue.id

    {open_decision_count, open_decision_count_health} =
      Map.get(decision_counts, identifier, {0, :unavailable})

    latch = Map.get(latch_statuses, issue.id, :none)
    release = Map.get(state.released_claims, issue.id)
    idle_evidence = idle_evidence(state, issue, latch, open_decision_count, now_ms, terminal_states)

    %{
      issue_id: issue.id,
      identifier: identifier,
      tracker_identity: Issue.tracker_identity(issue),
      state: issue.state,
      work_state: idle_issue_work_state(issue),
      pause_reason: idle_issue_pause_reason(issue),
      tag: State.issue_tag(issue),
      title: issue.title,
      url: issue.url,
      tracker_paused: Issue.paused?(issue),
      executor_owner: Issue.executor_owner(issue),
      queue_depth: OM.queue_depth_for_issue(state, identifier),
      # #1453 supplies the idle-reason evidence; #1457 renders it.
      dispatch_latch: idle_evidence.dispatch_latch,
      auto_resume_retry_in_ms: idle_evidence.auto_resume_retry_in_ms,
      dispatch_hold_reason: idle_evidence.dispatch_hold_reason,
      capacity_hold_active?: idle_evidence.capacity_hold_active?,
      dispatch_decline_reason: Map.get(state.dispatch_declines, issue.id),
      dispatch_authorization: issue.dispatch_authorization,
      dispatch_authorization_actor: issue.dispatch_authorization_actor,
      dispatch_authorization_reason: issue.dispatch_authorization_reason,
      waiting_reason: idle_evidence_waiting_reason(idle_evidence, release),
      capacity_reason: capacity_waiting(state, idle_evidence_waiting_reason(idle_evidence, release)),
      claim_released?: not is_nil(release),
      claim_release_cause: release && release.cause,
      blocked_by: known_blocked_by(issue),
      open_decision_count: open_decision_count,
      open_decision_count_health: open_decision_count_health,
      priority: Map.get(issue, :priority),
      activity_stage: activity_stage(Issue.tracker_identity(issue), activity_by_identity),
      ci_result: cached_ci_result(state, identifier)
    }
    |> Map.merge(progress_facts(Issue.tracker_identity(issue), activity_by_identity))
    |> Map.merge(issue_execution_facts(issue))
    |> WaitingReason.attach(state)
  end

  defp issue_execution_facts(%Issue{} = issue) do
    backend = CodingAgent.backend_for(issue)

    %{
      backend: backend,
      agent_family: CodingAgent.family_for(backend),
      requested_model: CodingAgent.model_for(issue),
      effort: CodingAgent.effort_for(issue)
    }
    |> Map.merge(issue_classification_facts(issue))
  end

  defp issue_execution_facts(_issue), do: %{}

  defp running_execution_facts(entry) do
    execution = session_execution(entry)
    backend = Map.get(execution, :backend)

    %{
      backend: backend,
      agent_family: CodingAgent.family_for(backend),
      route: Map.get(execution, :route),
      requested_model: Map.get(execution, :requested_model),
      resolved_model: Map.get(execution, :resolved_model),
      effort: Map.get(execution, :effort),
      account: Map.get(execution, :account),
      account_selection_reason: Map.get(execution, :account_selection_reason),
      skills: Map.get(execution, :skills),
      skill_preload: Map.get(execution, :skill_preload)
    }
    |> Map.merge(issue_classification_facts(Map.get(entry, :issue)))
  end

  defp issue_classification_facts(%Issue{} = issue) do
    %{
      complexity: issue_complexity(issue),
      labels: Issue.label_names(issue)
    }
  end

  defp issue_classification_facts(_issue), do: %{}

  defp cached_ci_result(%State{} = state, identifier) do
    result =
      state.ci_lifecycle
      |> Map.get(:poll_cache, %{})
      |> Map.get(identifier)

    case result do
      result when is_map(result) ->
        Map.put(result, :observed_at_ms, get_in(state.ci_lifecycle, [:ci_observed_at_ms, identifier]))

      _missing ->
        nil
    end
  end

  @spec next_poll_in_ms(integer() | nil, integer()) :: non_neg_integer() | nil
  def next_poll_in_ms(nil, _now_ms), do: nil

  def next_poll_in_ms(next_poll_due_at_ms, now_ms) when is_integer(next_poll_due_at_ms) do
    max(0, next_poll_due_at_ms - now_ms)
  end
end
