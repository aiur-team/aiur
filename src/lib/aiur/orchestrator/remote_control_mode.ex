defmodule Aiur.Orchestrator.RemoteControlMode do
  @moduledoc """
  Owns promotion and demotion of a running agent into remote-control mode.
  All functions execute inside the orchestrator GenServer process.
  """

  alias Aiur.Claude.{RemoteControl, ReplAgent}
  alias Aiur.{CodingAgent, Config}
  alias Aiur.HttpServer
  alias Aiur.Issue
  alias Aiur.Orchestrator.{AgentTeardown, Dispatcher, Redispatch, RetryEngine, State, StatusReport, TicketTransition, TrackerTasks}
  alias Aiur.Orchestrator.PauseResume.ControlCalls
  require Logger

  @spec set_remote_control(String.t(), boolean()) :: {:ok, :on | :off} | {:error, term()}
  def set_remote_control(issue_identifier, on?),
    do: set_remote_control(Aiur.Project.whereis(Aiur.Orchestrator), issue_identifier, on?)

  @spec set_remote_control(GenServer.server(), String.t(), boolean()) ::
          {:ok, :on | :off} | {:error, term()}
  def set_remote_control(server, issue_identifier, on?)
      when is_binary(issue_identifier) and is_boolean(on?),
      do: control_api_call(server, {:set_remote_control, issue_identifier, on?}, 10_000)

  @doc false
  @spec redispatch(String.t(), String.t() | nil) :: {:ok, term()} | {:error, term()}
  def redispatch(identifier, backend \\ nil), do: redispatch(Aiur.Project.whereis(Aiur.Orchestrator), identifier, backend)

  @spec redispatch(GenServer.server(), String.t(), String.t() | nil) :: {:ok, term()} | {:error, term()}
  def redispatch(server, identifier, backend)
      when is_binary(identifier) and (is_nil(backend) or is_binary(backend)),
      do: control_api_call(server, {:redispatch, identifier, backend}, 120_000)

  @doc false
  @spec redispatch_call(State.t(), String.t(), String.t() | nil) :: {:reply, term(), State.t()}
  def redispatch_call(%State{} = state, identifier, backend) do
    ControlCalls.redispatch_call(state, identifier, backend)
  end

  @doc false
  @spec redispatch_call_unchecked(State.t(), String.t(), String.t() | nil, keyword()) :: {term(), State.t()}
  def redispatch_call_unchecked(state, identifier, backend, opts \\ []) do
    Redispatch.call(state, identifier, backend, opts)
  end

  @spec ensure_remote_control_trust(Path.t()) :: :ok | {:error, term()}
  def ensure_remote_control_trust(workspace),
    do: ensure_remote_control_trust(Aiur.Project.whereis(Aiur.Orchestrator), workspace)

  @spec ensure_remote_control_trust(GenServer.server(), Path.t()) ::
          :ok | {:error, term()}
  def ensure_remote_control_trust(server, workspace) when is_binary(workspace),
    do: control_api_call(server, {:ensure_remote_control_trust, workspace}, 10_000)

  @spec set_remote_control_call(State.t(), String.t(), boolean()) ::
          {:reply, term(), State.t()}
  @spec set_remote_control_call(State.t(), String.t(), boolean(), keyword()) :: {:reply, term(), State.t()} | {:noreply, State.t()}
  def set_remote_control_call(%State{} = state, issue_identifier, on?, opts \\ []) do
    if Keyword.has_key?(opts, :from) and TrackerTasks.running?(state, {:remote_control, issue_identifier}) do
      {:reply, {:error, :remote_control_change_in_progress}, state}
    else
      {reply, state} = set_remote_control_reply(state, issue_identifier, on?, opts)
      StatusReport.notify_dashboard(state)
      if reply == :deferred, do: {:noreply, state}, else: {:reply, reply, state}
    end
  end

  @spec ensure_remote_control_trust_call(State.t(), String.t()) ::
          {:reply, term(), State.t()}
  @spec ensure_remote_control_trust_call(State.t(), String.t(), GenServer.from() | nil) :: {:reply, term(), State.t()} | {:noreply, State.t()}
  def ensure_remote_control_trust_call(%State{} = state, workspace, from \\ nil)
      when is_binary(workspace) do
    ensure_remote_control_trust_call(state, workspace, from, &TrackerTasks.start/4)
  end

  @doc false
  @spec ensure_remote_control_trust_call(State.t(), String.t(), GenServer.from() | nil, (State.t(), term(), (-> term()), (State.t(), term() -> State.t()) -> State.t())) ::
          {:reply, term(), State.t()} | {:noreply, State.t()}
  def ensure_remote_control_trust_call(state, workspace, from, start_task)
      when is_binary(workspace) and is_function(start_task, 4) do
    trust_opts = remote_control_trust_opts()

    if is_nil(from) do
      {:reply, RemoteControl.ensure_workspace_trusted(workspace, trust_opts), state}
    else
      next =
        start_task.(state, {:rc_trust, workspace, make_ref()}, fn -> RemoteControl.ensure_workspace_trusted(workspace, trust_opts) end, fn current, result ->
          GenServer.reply(from, result)
          current
        end)

      {:noreply, next}
    end
  end

  @doc false
  @spec set_remote_control_reply(State.t(), String.t(), boolean(), keyword()) :: {term(), State.t()}
  def set_remote_control_reply(state, issue_identifier, on?, opts \\ []) do
    case State.find_running_by_identifier(state.running, issue_identifier) do
      running_entry when is_map(running_entry) ->
        if on?,
          do: promote_to_remote(state, running_entry, opts),
          else: demote_from_remote(state, running_entry, opts)

      _ ->
        {{:error, :not_running}, state}
    end
  end

  # Promote any running agent (headless `claude` or `codex`) to remote control:
  # add the durable `model:remote` label, stop the current agent, and
  # re-dispatch the same issue. The re-dispatch resolves `claude-repl` + forced
  # RC (the alias from `CodingAgent`) and resumes the transcript by cwd, so the
  # Executor gets a persistent REPL with RC attached on the same conversation.
  defp promote_to_remote(state, running_entry, opts) do
    issue = Map.get(running_entry, :issue)
    workspace = Map.get(running_entry, :workspace_path)
    dashboard_url_fun = Keyword.get(opts, :dashboard_url_fun, &HttpServer.base_url/0)

    cond do
      # Already remote (label present) — toggling on again is a no-op.
      CodingAgent.remote_control_forced?(issue) ->
        {{:ok, :on}, state}

      # v1 is local-only: a remote worker_host means the RC session would
      # attach on the wrong machine.
      not is_nil(Map.get(running_entry, :worker_host)) ->
        {{:error, :remote_unsupported}, state}

      is_nil(workspace) ->
        {{:error, :workspace_unavailable}, state}

      is_nil(dashboard_url_fun.()) ->
        {{:error, :remote_control_requires_dashboard}, state}

      true ->
        label = CodingAgent.remote_control_alias_label()
        relabeled = add_issue_label(issue, label)

        case redispatch_admission(state, relabeled, opts) do
          {:ok, admitted_state} ->
            promote_trusted_workspace(admitted_state, running_entry, relabeled, label, workspace, opts)

          {:error, reason, rejected_state} ->
            {{:error, reason}, rejected_state}
        end
    end
  end

  # Trust the workspace before tearing down the current agent. If trust fails
  # RC cannot attach, so abort with the current agent intact.
  defp promote_trusted_workspace(state, running_entry, relabeled, label, workspace, opts) do
    trust = Keyword.get(opts, :trust_fun, &RemoteControl.ensure_workspace_trusted/2)

    if from = Keyword.get(opts, :from) do
      fetch = fn ->
        trust_remote_workspace({label, opts, running_entry, trust, workspace})
      end

      defer_remote_change(state, running_entry, from, fetch, fn arg1, arg2 ->
        apply_remote_promotion(arg1, arg2, {label, opts, relabeled})
      end)
    else
      trust_and_promote(state, running_entry, relabeled, label, workspace, opts, trust)
    end
  end

  defp trust_and_promote(state, running_entry, relabeled, label, workspace, opts, trust) do
    case trust.(workspace, remote_control_trust_opts()) do
      :ok ->
        do_promote_to_remote(state, running_entry, relabeled, label, opts)

      {:error, reason} ->
        Logger.error("Remote Control promote trust failed: #{rc_log_context(running_entry)} workspace=#{workspace} reason=#{inspect(reason)}")

        {{:error, {:rc_trust_failed, reason}}, state}
    end
  end

  defp do_promote_to_remote(state, running_entry, relabeled, label, opts) do
    add_label = Keyword.get(opts, :add_label_fun, &TicketTransition.write_marker(&1, :add, &2, writer: :remote_control_mode))

    case add_label.(Map.get(running_entry, :identifier), label) do
      :ok ->
        teardown = Keyword.get(opts, :teardown_fun, &teardown_for_redispatch/2)
        state = teardown.(state, running_entry)
        state = drop_redispatch_entry(state, relabeled.id)

        Logger.info("Remote Control promote; re-dispatching with model:remote: #{rc_log_context(running_entry)}")

        {{:ok, :on}, redispatch_prior_work(state, relabeled, running_entry, opts)}

      {:error, reason} ->
        Logger.error("Remote Control promote label-add failed: #{rc_log_context(running_entry)} reason=#{inspect(reason)}")

        {{:error, {:rc_label_failed, reason}}, state}
    end
  end

  # Demote a remote-control agent back to the default backend: remove the
  # label, stop the current REPL agent, and re-dispatch. `r` is a true toggle.
  defp demote_from_remote(state, running_entry, opts) do
    issue = Map.get(running_entry, :issue)

    cond do
      # Not remote (no label) — toggling off again is a no-op.
      not CodingAgent.remote_control_forced?(issue) ->
        {{:ok, :off}, state}

      is_nil(Map.get(running_entry, :workspace_path)) ->
        {{:error, :workspace_unavailable}, state}

      true ->
        label = CodingAgent.remote_control_alias_label()
        relabeled = remove_issue_label(issue, label)

        case redispatch_admission(state, relabeled, opts) do
          {:ok, admitted_state} ->
            remove_remote_label_and_redispatch(admitted_state, running_entry, relabeled, label, opts)

          {:error, reason, rejected_state} ->
            {{:error, reason}, rejected_state}
        end
    end
  end

  defp remove_remote_label_and_redispatch(state, running_entry, relabeled, label, opts) do
    if from = Keyword.get(opts, :from) do
      fetch = fn -> remove_remote_control_label({label, opts, running_entry}) end

      defer_remote_change(state, running_entry, from, fetch, fn arg1, arg2 ->
        apply_remote_demotion(arg1, arg2, {label, opts, relabeled})
      end)
    else
      finish_demote(state, running_entry, relabeled, label, opts)
    end
  end

  defp defer_remote_change(state, running_entry, from, fetch, complete) do
    identifier = Map.get(running_entry, :identifier)

    next =
      TrackerTasks.start(state, {:remote_control, identifier}, fetch, fn arg1, arg2 ->
        apply_remote_control_change(arg1, arg2, {complete, from, identifier, running_entry})
      end)

    {:deferred, next}
  end

  defp finish_demote(state, running_entry, relabeled, label, opts) do
    remove_label = Keyword.get(opts, :remove_label_fun, &TicketTransition.write_marker(&1, :remove, &2, writer: :remote_control_mode))

    case remove_label.(Map.get(running_entry, :identifier), label) do
      :ok ->
        teardown = Keyword.get(opts, :teardown_fun, &teardown_for_redispatch/2)
        state = teardown.(state, running_entry)
        state = drop_redispatch_entry(state, relabeled.id)

        Logger.info("Remote Control demote; re-dispatching as default backend: #{rc_log_context(running_entry)}")

        {{:ok, :off}, redispatch_prior_work(state, relabeled, running_entry, opts)}

      {:error, reason} ->
        Logger.error("Remote Control demote label-remove failed: #{rc_log_context(running_entry)} reason=#{inspect(reason)}")

        {{:error, {:rc_label_failed, reason}}, state}
    end
  end

  defp redispatch_prior_work(state, issue, running_entry, opts) do
    dispatch = Keyword.get(opts, :dispatch_fun, &Dispatcher.do_dispatch_issue/5)

    state =
      dispatch.(state, issue, nil, nil, prior_work: Config.agent_prior_work_continuation?())

    ensure_redispatch_started(state, running_entry, issue, opts)
  end

  defp ensure_redispatch_started(state, running_entry, issue, opts, retry_metadata \\ %{}) do
    if live_running_entry?(Map.get(state.running, issue.id)) or
         Map.has_key?(state.retry_attempts, issue.id) do
      state
    else
      schedule_retry = Keyword.get(opts, :schedule_retry_fun, &RetryEngine.schedule_issue_retry/4)
      next_attempt = RetryEngine.next_retry_attempt_from_running(running_entry)

      schedule_retry.(
        state,
        issue.id,
        next_attempt,
        %{
          identifier: issue.identifier,
          tracker_identity: Issue.tracker_identity(issue),
          error: "remote-control redispatch did not start",
          prior_work: Config.agent_prior_work_continuation?(),
          worker_host: Map.get(running_entry, :worker_host),
          workspace_path: Map.get(running_entry, :workspace_path)
        }
        |> Map.merge(retry_metadata)
      )
    end
  end

  defp live_running_entry?(%{pid: pid}) when is_pid(pid), do: true
  defp live_running_entry?(_entry), do: false

  defp redispatch_admission(state, issue, opts) do
    ready = Keyword.get(opts, :dispatch_ready_fun, &Dispatcher.admit_redispatch/3)

    case ready.(state, issue, nil) do
      {:ok, admitted_state} -> {:ok, admitted_state}
      :ok -> {:ok, state}
      {:error, reason, rejected_state} -> {:error, reason, rejected_state}
      {:error, reason} -> {:error, reason, state}
    end
  end

  defp drop_redispatch_entry(state, issue_id),
    do: %{state | running: Map.delete(state.running, issue_id)}

  # Stop the current agent cleanly so the same issue can be re-dispatched under
  # a different backend. Mirrors `terminate_running_issue/3`'s task-teardown
  # half (stop RC, kill the REPL pane+pid, close chat streams, demonitor, kill
  # the task) but KEEPS the entry in `state.running` and does NOT clean the
  # workspace or release the claim — the workspace is reused so the re-dispatched
  # agent resumes the transcript by cwd. Demonitor BEFORE killing so the agent
  # :DOWN handler doesn't fire a retry that re-dispatches underneath us.
  #
  # Public (not just used by promote/demote) so other backend-swap flows —
  # `Aiur.Orchestrator.RateLimitFallback`'s codex<->claude reroute — reuse the
  # exact same teardown ordering rather than duplicating it. `reason` is
  # forwarded to the chat-stream close broadcast so a non-RC caller's
  # teardown doesn't get logged/reported under a misleading `:remote_control`
  # cause; it defaults to `:remote_control` so the two existing callers here
  # are unaffected.
  @doc false
  @spec teardown_for_redispatch(State.t(), map(), atom()) :: State.t()
  def teardown_for_redispatch(state, running_entry, reason \\ :remote_control) do
    issue_id = get_in(running_entry, [:issue, Access.key(:id)])
    identifier = Map.get(running_entry, :identifier)
    pid = Map.get(running_entry, :pid)
    ref = Map.get(running_entry, :ref)

    AgentTeardown.kill_repl_session(running_entry)
    AgentTeardown.close_active_chat_streams(identifier, reason)
    if is_reference(ref), do: Process.demonitor(ref, [:flush])
    if is_pid(pid), do: AgentTeardown.terminate_task(pid)

    cleared =
      running_entry
      |> Map.put(:pid, nil)
      |> Map.put(:ref, nil)
      |> Map.put(:staged_at, DateTime.utc_now())

    %{
      state
      | running: Map.put(state.running, issue_id, cleared),
        retry_attempts: Map.delete(state.retry_attempts, issue_id)
    }
    |> AgentTeardown.clear_transient_reason_labels(issue_id)
  end

  @doc false
  @spec add_issue_label(Issue.t(), String.t()) :: Issue.t()
  def add_issue_label(%Issue{labels: labels} = issue, label) do
    down = String.downcase(label)
    if down in labels, do: issue, else: %{issue | labels: labels ++ [down]}
  end

  @doc false
  @spec remove_issue_label(Issue.t(), String.t()) :: Issue.t()
  def remove_issue_label(%Issue{labels: labels} = issue, label) do
    down = String.downcase(label)
    %{issue | labels: Enum.reject(labels, &(&1 == down))}
  end

  defp rc_log_context(entry) do
    issue_id = get_in(entry, [:issue, Access.key(:id)])
    "issue_id=#{issue_id} issue_identifier=#{Map.get(entry, :identifier)}"
  end

  defp control_api_call(server, request, timeout) do
    if GenServer.whereis(server) do
      GenServer.call(server, request, timeout)
    else
      {:error, :unavailable}
    end
  catch
    :exit, {:timeout, _} -> {:error, :timeout}
    :exit, _ -> {:error, :unavailable}
  end

  # Tests redirect the trust-config write off the real `~/.claude.json`.
  @doc false
  @spec remote_control_trust_opts() :: keyword()
  def remote_control_trust_opts do
    case Application.get_env(:aiur, :remote_control_claude_json) do
      path when is_binary(path) -> [path: path]
      _ -> []
    end
  end

  # The indicator reflects a *live* remote session, not the label. The REPL
  # only earns RC mode when it actually attaches and prints its
  # `https://claude.ai/code/session_…` banner, which the runner forwards to
  # `:repl_rc_session_url` (a capability token, never logged). A labeled issue
  # whose RC never attached — degraded to headless, or routed to a backend that
  # has no RC path at all (codex) — has no URL, so it shows no phone icon.
  @doc false
  @spec remote_control_summary(map()) :: %{status: :on, session_url: String.t()} | nil
  def remote_control_summary(entry) do
    issue = Map.get(entry, :issue)

    with true <- is_map(issue) and match?(%Issue{}, issue),
         true <- CodingAgent.remote_control_forced?(issue),
         url when is_binary(url) <- Map.get(entry, :repl_rc_session_url) do
      %{status: :on, session_url: url}
    else
      _ -> nil
    end
  end

  @doc false
  @spec cleanup_stray_remote_control_servers() :: :ok
  def cleanup_stray_remote_control_servers do
    RemoteControl.reap_orphaned_servers()
    ReplAgent.reap_orphaned_panes()
  rescue
    _ -> :ok
  end

  defp trust_remote_workspace({label, opts, running_entry, trust, workspace}) do
    case trust.(workspace, remote_control_trust_opts()) do
      :ok ->
        add_label = Keyword.get(opts, :add_label_fun, &TicketTransition.write_marker(&1, :add, &2, writer: :remote_control_mode))

        case add_label.(Map.get(running_entry, :identifier), label) do
          :ok -> :ok
          {:error, reason} -> {:error, {:rc_label_failed, reason}}
        end

      {:error, reason} ->
        {:error, {:rc_trust_failed, reason}}
    end
  end

  defp apply_remote_promotion(current, entry, {label, opts, relabeled}) do
    do_promote_to_remote(
      current,
      entry,
      relabeled,
      label,
      Keyword.put(opts, :add_label_fun, fn _, _ -> :ok end)
    )
  end

  defp remove_remote_control_label({label, opts, running_entry}) do
    remove_label = Keyword.get(opts, :remove_label_fun, &TicketTransition.write_marker(&1, :remove, &2, writer: :remote_control_mode))

    case remove_label.(Map.get(running_entry, :identifier), label) do
      :ok -> :ok
      {:error, reason} -> {:error, {:rc_label_failed, reason}}
    end
  end

  defp apply_remote_demotion(current, entry, {label, opts, relabeled}) do
    finish_demote(
      current,
      entry,
      relabeled,
      label,
      Keyword.put(opts, :remove_label_fun, fn _, _ -> :ok end)
    )
  end

  defp apply_remote_control_change(
         current,
         result,
         {complete, from, identifier, running_entry}
       ) do
    current_entry = State.find_running_by_identifier(current.running, identifier)

    {reply, current} =
      case result do
        :ok ->
          if TrackerTasks.same_runner?(current_entry, running_entry) do
            complete.(current, current_entry)
          else
            {{:error, :stale_runner}, current}
          end

        {:error, _} = error ->
          {error, current}
      end

    GenServer.reply(from, reply)
    StatusReport.notify_dashboard(current)
    current
  end
end
