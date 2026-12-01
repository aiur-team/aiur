defmodule Aiur.Orchestrator.WorkspaceCleanup do
  @moduledoc """
  Owns orchestrator WorkspaceCleanup behavior.

  The functions run inside the orchestrator GenServer process, except the
  save and retention of a closed ticket's workspace. That work can take as long
  as the uncommitted-work save it includes (#2743), so
  `start_terminal_workspace_cleanups/1` runs it in one task under
  `Aiur.TaskSupervisor`, one workspace after the other, and sends
  `{:workspace_cleanup_finished, workspace_identifier, result}` to the caller
  after each. Startup cleanup runs in a task and dispatch waits for it; it
  runs one `git status` with a short
  time limit per workspace and keeps a dirty workspace for the dispatch-time
  recreate, which saves the work in the runner process.

  Because the terminal cleanup runs in a task, the ticket can be reopened and
  dispatched while its save runs, and the new runner claims the workspace
  lease. Immediately before the delete, the cleanup reads the lease again. A
  lease whose generation was not there when the cleanup was requested belongs
  to a new run: the workspace and the save are kept, the restore notices do
  not expire, and the result is `{:skipped, :live_lease}`. The lease of the
  closing run, which can still be reaping, does not stop the delete, as before
  #2743.

  An exception, exit or throw in one entry is logged and reported, and the
  remaining entries still run. A workspace whose cleanup crashed before the
  delete stays in place until the terminal sweep at the next daemon start.
  """

  require Logger

  alias Aiur.Alerts.ClosedTicket
  alias Aiur.{Commands, Config, Issue, SessionHandle, TestTicketScope, Tracker, Workspace}
  alias Aiur.Listener.ModeStore
  alias Aiur.Orchestrator.{ClosedTicketTranscriptArchive, DispatchPolicy, DockerCleanup, Lifecycle, RetryEngine, State, TrackerHealth, TrackerTasks}
  alias Aiur.Retention.Policy
  alias Aiur.Workspace.{Layout, Ownership, WipPreservation}

  @type terminal_cleanup :: {ticket :: String.t(), workspace_identifier :: String.t(), worker_host :: String.t() | nil}

  @decision_moot_retry_delays_ms [250, 1_000, 5_000]

  @spec cleanup_issue_workspace(binary() | term(), binary() | nil) :: :ok
  def cleanup_issue_workspace(identifier, worker_host \\ nil)

  def cleanup_issue_workspace(identifier, worker_host) when is_binary(identifier) do
    Workspace.remove_issue_workspaces(identifier, worker_host, ticket: identifier, keep_dirty?: true)
  end

  @doc false
  @spec cleanup_terminal_issue_artifacts(binary() | term(), binary() | nil) :: :ok
  def cleanup_terminal_issue_artifacts(identifier, worker_host \\ nil)

  def cleanup_terminal_issue_artifacts(identifier, worker_host) when is_binary(identifier) do
    DockerCleanup.start_ticket_cleanup(identifier)
    start_terminal_workspace_cleanups([{identifier, identifier, worker_host}])
    clear_session_handle(identifier)
    clear_listen_mode(identifier)
  end

  @doc """
  Saves and moves closed workspaces to trash off the calling process.
  Each entry names the ticket (for alerts), the workspace identifier (the
  workspace leaf) and the worker host. Closing a ticket also expires the
  restore notices of its workspace.
  """
  @spec start_terminal_workspace_cleanups([terminal_cleanup()], keyword()) :: :ok
  def start_terminal_workspace_cleanups(cleanups, opts \\ [])
  def start_terminal_workspace_cleanups([], _opts), do: :ok

  def start_terminal_workspace_cleanups(cleanups, opts) when is_list(cleanups) do
    notify = self()
    # The lease generation of each ticket at request time. The closing run's
    # lease can still be reaping; any other lease found before the delete
    # belongs to a new run.
    cleanups = Enum.map(cleanups, fn {ticket, _workspace_identifier, _worker_host} = entry -> {entry, lease_generation(ticket)} end)

    run = fn ->
      resolve_closed_ticket_attentions(cleanups, opts)
      moot_closed_ticket_decisions(cleanups, opts)
      Enum.each(cleanups, &run_terminal_workspace_cleanup_entry(&1, notify, opts))
    end

    case Process.whereis(Aiur.TaskSupervisor) && Task.Supervisor.start_child(Aiur.TaskSupervisor, run) do
      {:ok, _pid} ->
        :ok

      other ->
        Logger.warning("Running terminal workspace cleanup inline; task supervisor unavailable: #{inspect(other)}")
        run.()
    end
  end

  # A failure here must not stop the workspace save and delete.
  defp resolve_closed_ticket_attentions(cleanups, opts) do
    tickets = Enum.map(cleanups, fn {{ticket, _, _}, _} -> ticket end)
    ClosedTicket.resolve(tickets, opts)
  rescue
    error -> Logger.warning("Closed-ticket attention resolution failed: #{Exception.message(error)}")
  end

  defp moot_closed_ticket_decisions(cleanups, opts) do
    tickets = MapSet.new(cleanups, fn {{ticket, _, _}, _} -> ticket end)
    store = Keyword.get(opts, :decision_store)

    case moot_closed_ticket_decisions_once(tickets, store) do
      :ok -> :ok
      {:error, reason} -> retry_closed_ticket_decision_mooting(tickets, store, reason, @decision_moot_retry_delays_ms)
    end
  rescue
    error -> Logger.warning("Closed-ticket decision retirement failed: #{Exception.message(error)}")
  catch
    kind, reason -> Logger.warning("Closed-ticket decision retirement failed: #{kind} #{inspect(reason)}")
  end

  defp moot_closed_ticket_decisions_once(tickets, store) do
    list_closed_ticket_decisions(store)
    |> Enum.filter(&(MapSet.member?(tickets, &1.ticket.identifier) and &1.decision_status in [:open, :deferred]))
    |> Enum.reduce_while(:ok, fn decision, :ok ->
      case moot_closed_ticket_decision(
             decision.decision_id,
             %{
               "reason_class" => "ticket_closed",
               "reason" => "Ticket #{decision.ticket.identifier} closed; the decision is obsolete."
             },
             [actor: %{kind: :system, id: "closed-ticket-cleanup"}],
             store
           ) do
        {:ok, _result} -> {:cont, :ok}
        {:error, reason} -> {:halt, {:error, {decision.decision_id, reason}}}
      end
    end)
  rescue
    error -> {:error, {:exception, Exception.message(error)}}
  catch
    kind, reason -> {:error, {kind, reason}}
  end

  defp list_closed_ticket_decisions(nil), do: Commands.list_decisions()
  defp list_closed_ticket_decisions(store), do: Commands.list_decisions(store)

  defp moot_closed_ticket_decision(decision_id, payload, opts, nil),
    do: Commands.moot(decision_id, payload, opts)

  defp moot_closed_ticket_decision(decision_id, payload, opts, store),
    do: Commands.moot(decision_id, payload, opts, store)

  defp retry_closed_ticket_decision_mooting(tickets, store, _reason, [delay | delays]) do
    Process.sleep(delay)

    case moot_closed_ticket_decisions_once(tickets, store) do
      :ok -> :ok
      {:error, retry_reason} -> retry_closed_ticket_decision_mooting(tickets, store, retry_reason, delays)
    end
  end

  defp retry_closed_ticket_decision_mooting(_tickets, _store, reason, []) do
    Logger.warning("Closed-ticket decision retirement failed after retries: #{inspect(reason)}")
  end

  defp run_terminal_workspace_cleanup_entry({{ticket, workspace_identifier, _worker_host}, _known_generation} = entry, notify, opts) do
    # One cleanup of a workspace at a time, even when a teardown and a sweep
    # ask for the same one.
    result =
      contain(ticket, workspace_identifier, fn ->
        :global.trans({{__MODULE__, workspace_identifier}, self()}, fn -> clean_up_terminal_workspace(entry, opts) end)
      end)

    send(notify, {:workspace_cleanup_finished, workspace_identifier, result})
  end

  defp clean_up_terminal_workspace({{ticket, workspace_identifier, worker_host}, known_generation}, cleanup_opts) do
    guard = fn -> new_run_lease_guard(ticket, known_generation, cleanup_opts) end
    opts = [ticket: ticket, terminal?: true, destroy_guard: guard]

    case guard.() do
      :ok ->
        archive_and_remove_workspace(ticket, workspace_identifier, worker_host, opts)

      skipped ->
        skipped
    end
  end

  defp archive_and_remove_workspace(ticket, workspace_identifier, worker_host, opts) do
    case archive_workspace_logs(workspace_identifier, worker_host) do
      :ok ->
        remove_workspace(ticket, workspace_identifier, worker_host, opts)

      {:error, reason} ->
        Logger.warning("Kept closed ticket's workspace because transcript archive failed ticket=#{ticket} workspace=#{workspace_identifier} reason=#{inspect(reason)}")
        {:error, {:transcript_archive_failed, reason}}
    end
  end

  defp remove_workspace(ticket, workspace_identifier, worker_host, opts) do
    case Workspace.remove_issue_workspaces(workspace_identifier, worker_host, opts) do
      {:skipped, :live_lease} = skipped ->
        Logger.warning("Kept closed ticket's workspace: a new run claimed it during the cleanup; the save and its notices are kept ticket=#{ticket} workspace=#{workspace_identifier}")
        skipped

      {:error, reason} ->
        {:error, reason}

      :ok ->
        WipPreservation.expire_notices(Layout.safe_identifier(workspace_identifier))
    end
  end

  defp archive_workspace_logs(identifier, worker_host) do
    ClosedTicketTranscriptArchive.archive(identifier, worker_host)
  end

  @doc false
  # Runs one cleanup entry so that an exception, an exit or a throw becomes
  # `{:error, message}` and the task goes on to the next entry.
  @spec contain(term(), term(), (-> result)) :: result | {:error, String.t()} when result: term()
  def contain(ticket, workspace_identifier, fun) do
    fun.()
  rescue
    error -> crashed(ticket, workspace_identifier, Exception.message(error))
  catch
    kind, reason when kind in [:exit, :throw] -> crashed(ticket, workspace_identifier, "#{kind}: #{inspect(reason)}")
  end

  defp crashed(ticket, workspace_identifier, message) do
    Logger.error("Terminal workspace cleanup failed ticket=#{ticket} workspace=#{workspace_identifier} error=#{message}")
    {:error, message}
  end

  defp lease_generation(ticket) when is_binary(ticket) do
    case Ownership.current(ticket) do
      {:ok, %{generation: generation}} -> generation
      :none -> nil
    end
  end

  defp lease_generation(_ticket), do: nil

  @doc false
  @spec new_run_lease_guard(String.t(), term()) :: :ok | {:skipped, term()}
  def new_run_lease_guard(ticket, known_generation), do: new_run_lease_guard(ticket, known_generation, [])

  @doc false
  @spec new_run_lease_guard(String.t(), term(), keyword()) :: :ok | {:skipped, term()}
  def new_run_lease_guard(ticket, known_generation, opts) do
    case Keyword.get(opts, :ownership_result, Ownership.current(ticket)) do
      :none -> no_open_pull_request(ticket, opts)
      {:ok, %{generation: ^known_generation}} -> no_open_pull_request(ticket, opts)
      {:ok, _new_lease} -> Policy.cleanup_gate(true, "unknown", false, :unknown)
    end
  end

  defp no_open_pull_request(ticket, opts) do
    fetch = Keyword.get(opts, :open_pr_fetcher, &Aiur.CodeHost.fetch_open_pull_requests_for_branch/1)
    available? = Keyword.get(opts, :code_host_available?, Aiur.CodeHost.available?())
    tracker_kind = Keyword.get(opts, :tracker_kind, Config.settings!().tracker.kind)

    {pr_state, pr_error} =
      case {tracker_kind, available?} do
        {"github", true} ->
          case fetch.(ticket) do
            {:ok, []} -> {:none, nil}
            {:ok, _pull_requests} -> {:open, nil}
            {:error, reason} -> {:unknown, reason}
          end

        {"memory", _} ->
          {:none, nil}

        _ ->
          {:unknown, nil}
      end

    case Policy.cleanup_gate(false, tracker_kind, available?, pr_state) do
      {:skipped, :pull_request_state_unavailable} when not is_nil(pr_error) ->
        {:skipped, {:pull_request_state_unavailable, pr_error}}

      result ->
        result
    end
  end

  @doc false
  @spec clear_session_handle(binary() | term()) :: :ok
  def clear_session_handle(identifier) when is_binary(identifier) do
    if TestTicketScope.allowed_identifier?(identifier), do: SessionHandle.clear(identifier), else: :ok
  end

  def clear_session_handle(_identifier), do: :ok

  @doc false
  @spec clear_listen_mode(binary() | term()) :: :ok
  def clear_listen_mode(identifier) when is_binary(identifier) do
    if TestTicketScope.allowed_identifier?(identifier) do
      case ModeStore.clear(identifier) do
        :ok -> :ok
        {:error, reason} -> Logger.warning("Could not clear listener mode ticket=#{identifier} reason=#{inspect(reason)}")
      end
    end

    :ok
  end

  def clear_listen_mode(_identifier), do: :ok

  @doc false
  @spec start_startup_workspace_cleanup(State.t(), keyword()) :: State.t()
  def start_startup_workspace_cleanup(%State{} = state, opts \\ []) do
    terminal_cleanup = Keyword.get(opts, :terminal_cleanup_fun, &run_terminal_workspace_cleanup/1)
    todo_cleanup = Keyword.get(opts, :todo_cleanup_fun, &run_startup_todo_workspace_cleanup/1)

    TrackerTasks.start(
      state,
      :startup_workspace_cleanup,
      fn ->
        state |> terminal_cleanup.() |> todo_cleanup.()
        :ok
      end,
      fn current, result ->
        if result != :ok, do: Logger.warning("Startup workspace cleanup task failed: #{inspect(result)}; normal workspace lease guards remain active")
        if Keyword.get(opts, :wake?, true), do: Lifecycle.wake_tick(current), else: current
      end
    )
  end

  @spec run_startup_todo_workspace_cleanup(State.t()) :: State.t()
  def run_startup_todo_workspace_cleanup(%State{} = state) do
    case ensure_terminal_workspace_cleanup_preflight(state) do
      {:ok, state} ->
        cleanup_todo_workspaces_after_preflight(state)

      {:skip, reason, state} ->
        Logger.debug("Skipping startup todo workspace cleanup: #{RetryEngine.format_retry_preflight_error(reason)}")

        state

      {:error, reason, state} ->
        Logger.warning("Skipping startup todo workspace cleanup: #{RetryEngine.format_retry_preflight_error(reason)}")

        state
    end
  end

  defp cleanup_todo_workspaces_after_preflight(%State{} = state) do
    case Tracker.fetch_issues_by_states(configured_todo_states(), quiet_auth_errors?: true) do
      {:ok, issues} ->
        issues
        |> Enum.filter(&todo_issue_for_startup_cleanup?/1)
        |> Enum.each(&cleanup_issue_workspace_for_issue/1)

        state

      {:error, reason} ->
        Logger.debug("Skipping startup todo workspace cleanup; failed to fetch todo issues: #{inspect(reason)}")

        state
    end
  end

  defp configured_todo_states do
    Config.settings!().tracker.active_states
    |> Enum.filter(&(DispatchPolicy.state_slug(&1) == "todo"))
    |> case do
      [] -> ["todo"]
      states -> states
    end
  end

  defp todo_issue_for_startup_cleanup?(%Issue{state: state}) do
    DispatchPolicy.state_slug(state) == "todo"
  end

  defp todo_issue_for_startup_cleanup?(_issue), do: false

  @spec run_terminal_workspace_cleanup(State.t()) :: State.t()
  def run_terminal_workspace_cleanup(%State{} = state) do
    case ensure_terminal_workspace_cleanup_preflight(state) do
      {:ok, state} ->
        cleanup_terminal_workspaces_after_preflight(state)

      {:skip, reason, state} ->
        Logger.debug("Skipping startup terminal workspace cleanup: #{RetryEngine.format_retry_preflight_error(reason)}")

        state

      {:error, reason, state} ->
        Logger.warning("Skipping startup terminal workspace cleanup: #{RetryEngine.format_retry_preflight_error(reason)}")

        state
    end
  end

  defp ensure_terminal_workspace_cleanup_preflight(%State{} = state) do
    case TrackerHealth.ensure_tracker_preflight(state) do
      {:error, reason, state}
      when reason in [:missing_linear_api_token, :missing_linear_project_slug] ->
        {:skip, reason, state}

      result ->
        result
    end
  end

  defp cleanup_terminal_workspaces_after_preflight(%State{} = state) do
    case Tracker.fetch_issues_by_states(Config.settings!().tracker.terminal_states,
           quiet_auth_errors?: true
         ) do
      {:ok, issues} ->
        issues
        |> Enum.flat_map(&terminal_issue_cleanup/1)
        |> start_terminal_workspace_cleanups()

        state

      {:error, reason} ->
        log_terminal_workspace_cleanup_fetch_skip(reason)

        state
    end
  end

  defp log_terminal_workspace_cleanup_fetch_skip(reason)
       when reason in [:missing_linear_api_token, :missing_linear_project_slug] do
    Logger.debug("Skipping startup terminal workspace cleanup; failed to fetch terminal issues: #{inspect(reason)}")
  end

  defp log_terminal_workspace_cleanup_fetch_skip({:linear_api_status, 401} = reason) do
    Logger.debug("Skipping startup terminal workspace cleanup; failed to fetch terminal issues: #{inspect(reason)}")
  end

  defp log_terminal_workspace_cleanup_fetch_skip({:linear_api_request, :missing_linear_api_token} = reason) do
    Logger.debug("Skipping startup terminal workspace cleanup; failed to fetch terminal issues: #{inspect(reason)}")
  end

  defp log_terminal_workspace_cleanup_fetch_skip(reason) do
    Logger.warning("Skipping startup terminal workspace cleanup; failed to fetch terminal issues: #{inspect(reason)}")
  end

  # The startup sweep of closed tickets runs in one task, one workspace after
  # the other, so a long list neither blocks the Orchestrator nor starts a git
  # process per ticket at once.
  defp terminal_issue_cleanup(%Issue{identifier: identifier, state: issue_state}) when is_binary(identifier) do
    if DispatchPolicy.terminal_issue_state?(issue_state, DispatchPolicy.terminal_state_set()) do
      clear_session_handle(identifier)
      clear_listen_mode(identifier)
      [{identifier, identifier, nil}]
    else
      []
    end
  end

  defp terminal_issue_cleanup(_issue), do: []

  # A todo ticket can still hold a workspace lease at startup, for example a
  # runner the Orchestrator just stopped whose guardian is still reaping it.
  # The lease owns the checkout until it is released, so leave it in place.
  defp cleanup_issue_workspace_for_issue(%Issue{identifier: identifier})
       when is_binary(identifier) do
    case Ownership.current(identifier) do
      :none -> cleanup_issue_workspace(identifier)
      {:ok, _lease} -> :ok
    end
  end

  defp cleanup_issue_workspace_for_issue(_issue), do: :ok
end
