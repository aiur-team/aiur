defmodule Aiur.Orchestrator.AgentTeardown do
  @moduledoc """
  Owns orchestrator teardown behavior.

  State-mutating functions execute inside the orchestrator GenServer process.
  Supervised shell cleanup helpers may be scheduled by an API observer.
  """

  require Logger

  alias Aiur.AgentPubSub
  alias Aiur.Opencode.ActiveTurns
  alias Aiur.Orchestrator.{CiLifecycle, DockerCleanup, LifecycleFenceExpiry, RetryEngine, State, TicketTransition, TokenAccounting, TrackedSet, TrackerTasks, WorkspaceCleanup}
  alias Aiur.Orchestrator.CommentWake.ReworkRetries
  alias Aiur.Ownership.Fence
  alias Aiur.ProcessTree
  alias Aiur.Tmux.Socket

  # Broadcast `aiur_turn_done` for every currently-active aiur turn on
  # `identifier`. The opencode bridge's chat-completion SSE handlers
  # subscribe to `agent:<identifier>` and rely on this broadcast to
  # close cleanly. Without it, killing the AgentRunner mid-turn (via
  # `terminate_task/1`) leaves the SSE streams subscribed until their
  # 10-minute watchdog fires, then they dump duplicate system messages
  # into the chat pane (one per pre-warmed opencode slot).
  @doc false
  @spec close_active_chat_streams(String.t(), term()) :: :ok
  def close_active_chat_streams(identifier, reason) when is_binary(identifier) do
    active_turn_ids(identifier)
    |> Enum.each(fn aiur_turn_id ->
      AgentPubSub.broadcast_aiur_turn_done(identifier, aiur_turn_id, reason)
      ActiveTurns.mark_closed(identifier, aiur_turn_id, reason)
    end)

    :ok
  end

  def close_active_chat_streams(_identifier, _reason), do: :ok

  defp active_turn_ids(identifier) do
    ActiveTurns.active_turn_ids(identifier)
  rescue
    ArgumentError -> []
  end

  defp terminate_reason(true), do: :terminal
  defp terminate_reason(false), do: :replaced

  @doc false
  @spec terminate_running_issue(State.t(), String.t(), boolean()) :: State.t()
  def terminate_running_issue(%State{} = state, issue_id, cleanup_workspace) do
    terminate_running_issue(state, issue_id, cleanup_workspace, terminate_reason(cleanup_workspace), :inline)
  end

  @doc false
  @spec terminate_running_issue(State.t(), String.t(), boolean(), term()) :: State.t()
  def terminate_running_issue(%State{} = state, issue_id, cleanup_workspace, stop_reason) do
    terminate_running_issue(state, issue_id, cleanup_workspace, stop_reason, :inline)
  end

  @doc false
  @spec terminate_cancelled_issue(State.t(), String.t()) :: State.t()
  def terminate_cancelled_issue(%State{} = state, issue_id) do
    terminate_running_issue(state, issue_id, true, terminate_reason(true), :supervised)
  end

  @doc false
  @spec clear_terminal_retries(State.t(), String.t(), String.t()) :: State.t()
  def clear_terminal_retries(state, issue_id, identifier) do
    {retry, retries} = Map.pop(state.retry_attempts, issue_id)
    if is_reference((retry || %{})[:timer_ref]), do: Process.cancel_timer(retry.timer_ref)

    state = %{
      state
      | retry_attempts: retries,
        auto_resume: Map.delete(state.auto_resume, issue_id),
        fallback_backoff: Map.delete(state.fallback_backoff, issue_id),
        released_claims: Map.delete(state.released_claims, issue_id)
    }

    state
    |> TrackerTasks.cancel({:retry_poll, issue_id})
    |> ReworkRetries.cancel_ticket_retries(identifier)
    |> RetryEngine.complete_issue(issue_id)
  end

  defp terminate_running_issue(%State{} = state, issue_id, cleanup_workspace, stop_reason, repl_cleanup) do
    state = CiLifecycle.cancel_ci_wait_rewake(state, issue_id)
    state = clear_transient_reason_labels(state, issue_id)

    case Map.get(state.running, issue_id) do
      nil ->
        RetryEngine.release_issue_claim(state, issue_id)

      %{pid: pid, ref: ref, identifier: identifier} = running_entry ->
        state = TokenAccounting.record_session_completion_totals(state, running_entry)
        worker_host = Map.get(running_entry, :worker_host)

        # `terminate_task/1` brutally kills the runner task, skipping the
        # `after stop_session` cleanup — kill the tracked REPL pane + pid
        # here so neither orphans on abort/terminal-state teardown.
        cleanup_repl_session(running_entry, repl_cleanup)

        # Close any open chat-completion SSE streams BEFORE killing the
        # task. `terminate_task/1` brutally kills the AgentRunner,
        # bypassing the normal `close_aiur_turn_streams` path; without
        # the explicit close the bridge streams stay subscribed at the
        # old `aiur_turn_id` and miss every event the next-dispatched
        # agent emits. The Executor sees an empty chat pane until the
        # 10-minute watchdog fires.
        close_active_chat_streams(identifier, stop_reason)

        if is_pid(pid) do
          terminate_task(pid)
        end

        if is_reference(ref) do
          Process.demonitor(ref, [:flush])
        end

        # Save and delete the workspace only after the runner is gone, so the
        # agent no longer writes to it while it is saved (#2743). The work runs
        # in a task; see `WorkspaceCleanup.start_terminal_workspace_cleanups/1`.
        # Terminal artifact cleanup also reaps the ticket's Docker containers.
        if cleanup_workspace do
          WorkspaceCleanup.cleanup_terminal_issue_artifacts(identifier, worker_host)
        else
          DockerCleanup.start_ticket_cleanup(identifier)
        end

        state = LifecycleFenceExpiry.recover_terminated_input(state, running_entry)
        Fence.unregister(identifier)

        %{
          state
          | running: Map.delete(state.running, issue_id),
            claimed: MapSet.delete(state.claimed, issue_id),
            retry_attempts: Map.delete(state.retry_attempts, issue_id)
        }

      _ ->
        RetryEngine.release_issue_claim(state, issue_id)
    end
  end

  defp cleanup_repl_session(running_entry, :inline), do: kill_repl_session(running_entry)

  defp cleanup_repl_session(running_entry, :supervised),
    do: schedule_cancelled_shell_cleanup(running_entry)

  @doc false
  @spec schedule_cancelled_shell_cleanup(map()) :: :ok
  def schedule_cancelled_shell_cleanup(running_entry) when is_map(running_entry) do
    cleanup = fn ->
      _ = reap_orphaned_agent_shell(running_entry)
      kill_repl_session(running_entry)
    end

    case start_repl_cleanup(cleanup) do
      {:ok, _pid} ->
        :ok

      _unavailable ->
        _ = Task.start(cleanup)
        :ok
    end
  end

  defp start_repl_cleanup(cleanup) do
    Task.Supervisor.start_child(Aiur.TaskSupervisor, cleanup)
  catch
    :exit, _reason -> {:error, :unavailable}
  end

  # Mirrors `terminate_running_issue/3`'s task-teardown half (kill the
  # codex pid, demonitor the ref) but KEEPS the entry in `state.running`
  # with `control.status: :deactivated` and `pid: nil`. The row stays
  # visible in the AgentList at 🏁 / 100% green while the slot is freed.
  # Idempotent — re-running on an already-deactivated entry is a no-op.
  #
  # Mutates the entry directly via `put_in/2` rather than calling
  # `put_running_control_status/3`, whose guard whitelist only accepts
  # `[:paused, :working]` (it gates pause/resume control messages, which
  # `:deactivated` is not).
  @spec deactivate_running_issue(State.t(), term()) :: State.t()
  def deactivate_running_issue(%State{} = state, issue_id) do
    state = clear_transient_reason_labels(state, issue_id)

    case Map.get(state.running, issue_id) do
      nil ->
        state

      %{control: %{status: :deactivated}} ->
        # Already deactivated — observed the same label again.
        state

      %{pid: pid, ref: ref, identifier: identifier} = running_entry ->
        Logger.info("Issue deactivated (human-review): issue_id=#{issue_id} identifier=#{identifier}; keeping running entry, freeing slot")

        completed_provenance? = State.completed_provenance?(running_entry)

        state =
          if completed_provenance?,
            do: TokenAccounting.record_session_completion_totals(state, running_entry),
            else: state

        # Close any open chat-completion SSE streams for this identifier
        # BEFORE killing the task. `terminate_task/1` brutally kills the
        # AgentRunner, bypassing the normal `close_aiur_turn_streams`
        # path — without an explicit close, the bridge streams stay
        # subscribed for 10 minutes, hit their watchdog, and dump
        # duplicate "No turn activity in 10 minutes" system messages
        # into the chat pane (one per pre-warm slot).
        close_active_chat_streams(identifier, :deactivated)

        # Same brutal-kill gap as terminate_running_issue: reach the
        # tracked REPL pane + pid before the runner task dies.
        kill_repl_session(running_entry)

        if is_pid(pid) do
          terminate_task(pid)
        end

        DockerCleanup.start_ticket_cleanup(identifier)

        if is_reference(ref) do
          Process.demonitor(ref, [:flush])
        end

        state = LifecycleFenceExpiry.recover_terminated_input(state, running_entry)
        running_entry = Map.delete(running_entry, :expired_lifecycle_item_ids)
        existing_control = Map.get(running_entry, :control, %{})

        new_entry =
          running_entry
          |> Map.put(:pid, nil)
          |> Map.put(:ref, nil)
          |> Map.put(:control, Map.put(existing_control, :status, :deactivated))
          |> maybe_preserve_completed_provenance(completed_provenance?)

        new_state = %{
          state
          | running: Map.put(state.running, issue_id, new_entry),
            retry_attempts: Map.delete(state.retry_attempts, issue_id)
        }

        # Drop the id from the publisher's tracked set so in-flight events
        # from the just-killed codex task don't pass the gate and overwrite
        # the synthetic 100 bar sample U4 seeds.
        TrackedSet.refresh(new_state)
    end
  end

  @doc false
  @spec clear_transient_reason_labels(State.t(), String.t()) :: State.t()
  def clear_transient_reason_labels(state, issue_id) do
    running_entry = Map.get(state.running, issue_id, %{})
    issue = Map.get(running_entry, :issue, %{})
    identifier = Map.get(issue, :identifier) || to_string(issue_id)

    TrackerTasks.chain(
      state,
      {:runtime_reason_labels, identifier},
      fn ->
        TicketTransition.clear_transient_reason_modifiers(identifier,
          writer: :agent_teardown,
          current_labels: Map.get(issue, :labels, [])
        )
      end,
      fn current, result ->
        case result do
          :ok ->
            current

          {:error, reason} ->
            Logger.warning("runtime reason label cleanup failed: issue=#{identifier} reason=#{inspect(reason)}")
            current
        end
      end
    )
  end

  @doc false
  @spec terminate_task(term()) :: :ok
  def terminate_task(pid) when is_pid(pid) do
    case Task.Supervisor.terminate_child(Aiur.TaskSupervisor, pid) do
      :ok ->
        :ok

      {:error, :not_found} ->
        Process.exit(pid, :kill)
    end
  end

  def terminate_task(_pid), do: :ok

  @doc false
  @spec request_task_stop(term()) :: :ok | {:error, term()}
  def request_task_stop(pid) when is_pid(pid) do
    Process.exit(pid, :kill)
    :ok
  catch
    kind, reason -> {:error, {kind, reason}}
  end

  def request_task_stop(_pid), do: {:error, :invalid_pid}

  defp maybe_preserve_completed_provenance(entry, true) do
    entry
    |> Map.put(:completed_provenance, true)
    |> Map.put(:completion_totals_recorded, true)
  end

  defp maybe_preserve_completed_provenance(entry, false), do: entry

  # Kill the persistent-REPL pane + claude OS pid tracked on the running
  # entry. Idempotent and tolerant of a half-dead session (pane gone but
  # pid alive, or vice versa) — each kill is independent and a missing
  # pane/pid is a no-op.
  @doc false
  @spec kill_repl_session(map()) :: :ok
  def kill_repl_session(running_entry) do
    pane_id = Map.get(running_entry, :repl_pane_id)
    os_pid = Map.get(running_entry, :repl_os_pid)

    if is_binary(pane_id), do: Aiur.Tmux.kill_pane(Socket.agents(), pane_id)

    # The REPL pane's `exec claude` can spawn tool/MCP children that would
    # orphan and keep working on a single-pid kill, so reap the subtree.
    ProcessTree.graceful_kill_tree(os_pid)

    # The headless fallback has no pane; its `bash -c` wrapper leaves
    # claude/node grandchildren that reparent to init, so reap the subtree.
    ProcessTree.graceful_kill_tree(Map.get(running_entry, :headless_os_pid))

    :ok
  end

  @doc false
  @spec reap_orphaned_agent_shell(map()) :: :gone | :reaped
  def reap_orphaned_agent_shell(running_entry) when is_map(running_entry) do
    process_group_id = Map.get(running_entry, :headless_process_group_id)
    root_pid = Map.get(running_entry, :headless_os_pid) || Map.get(running_entry, :repl_os_pid)

    if ProcessTree.process_group_alive?(process_group_id) do
      case ProcessTree.graceful_kill_process_group(process_group_id) do
        {:ok, :reaped} -> :reaped
        _other -> reap_orphaned_root(root_pid)
      end
    else
      reap_orphaned_root(root_pid)
    end
  end

  def reap_orphaned_agent_shell(_running_entry), do: :gone

  defp reap_orphaned_root(root_pid) do
    if ProcessTree.process_alive?(root_pid) do
      ProcessTree.graceful_kill_tree(root_pid)
      :reaped
    else
      :gone
    end
  end
end
