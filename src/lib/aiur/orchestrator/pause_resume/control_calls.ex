defmodule Aiur.Orchestrator.PauseResume.ControlCalls do
  @moduledoc """
  Orchestrator call handlers for per-ticket pause, control requests, and control expiry.
  """

  import Aiur.Orchestrator.PauseGuard, only: [effective_paused?: 1]

  alias Aiur.Orchestrator
  alias Aiur.Orchestrator.ControlLifecycle
  alias Aiur.Orchestrator.PauseResume
  alias Aiur.Orchestrator.PauseResume.ControlRequest
  alias Aiur.Orchestrator.PauseResume.PauseRequest
  alias Aiur.Orchestrator.PauseResume.QueuedResumes
  alias Aiur.Orchestrator.RemoteControlMode
  alias Aiur.Orchestrator.State
  alias Aiur.Signal
  alias Aiur.TrackerIdentity
  require Logger

  @spec pause_agent_call(State.t(), String.t() | TrackerIdentity.t()) :: {:reply, term(), State.t()}
  def pause_agent_call(%State{} = state, issue_identifier) do
    guard_control_call(state, :pause, issue_identifier, fn ->
      {reply, state} = PauseRequest.pause_agent_reply(state, issue_identifier)
      {:reply, reply, state}
    end)
  end

  @doc false
  @spec redispatch_call(State.t(), String.t(), String.t() | nil) :: {:reply, term(), State.t()}
  def redispatch_call(%State{} = state, identifier, backend) do
    guard_control_call(state, :redispatch, identifier, fn ->
      if Orchestrator.TrackerTasks.running?(state, {:redispatch, identifier}) do
        {:reply, {:error, :redispatch_in_progress}, state}
      else
        {reply, next} = RemoteControlMode.redispatch_call_unchecked(state, identifier, backend)
        {:reply, reply, next}
      end
    end)
  end

  @doc false
  # Operator control calls run inside the Orchestrator GenServer, and that
  # process holds the agent registry (`state.running`). An exception raised
  # while handling one used to crash the Orchestrator: the supervisor restarted
  # it with an empty registry, so a live worker it did not re-adopt ran on
  # untracked (#2699). A control call is an operator request, never a reason
  # to lose the registry. Reply with a named error instead and keep the state
  # from before the call, because a handler that raised part way through
  # leaves no state that is safe to keep.
  #
  # The rollback covers in-memory Orchestrator state only. Side effects the
  # handler completed before it raised are not undone: a tracker label it
  # already changed stays changed, and a dispatch task it already spawned keeps
  # running without a registry entry (orphan adoption is #2705). That is why a
  # crash also raises an operator alert, not only a log line.
  @spec guard_control_call(State.t(), atom(), term(), (-> {:reply, term(), State.t()})) ::
          {:reply, term(), State.t()}
  def guard_control_call(%State{} = state, action, target, fun) when is_atom(action) and is_function(fun, 0) do
    fun.()
  catch
    kind, reason ->
      stacktrace = __STACKTRACE__
      summary = control_crash_summary(kind, reason, stacktrace)

      Logger.error(
        "Operator #{action} control call failed for #{control_target_label(target)}; the orchestrator kept its agent registry: " <>
          Exception.format(kind, reason, stacktrace)
      )

      emit_control_crash_alert(action, target, summary)
      {:reply, {:error, {:control_call_crashed, action, summary}}, state}
  end

  @doc false
  @spec emit_control_crash_alert(term(), term(), term()) :: term()
  def emit_control_crash_alert(action, target, summary) do
    label = control_target_label(target)

    Signal.agent_alert(
      "ticket.#{label}.agent.attention.control-call-crashed",
      "Operator #{action} of #{label} crashed inside the orchestrator (#{summary}). The agent registry was kept, " <>
        "but side effects the call made before it crashed (tracker labels, a started worker) were not undone; check the ticket.",
      issue: label,
      reason: summary,
      needs_attention: true,
      severity: "warning",
      event_source: :system
    )
  rescue
    exception ->
      Logger.warning("Control-call crash alert could not be emitted: #{Exception.message(exception)}")
      :ok
  end

  defp control_target_label(%TrackerIdentity{identifier: identifier}) when is_binary(identifier), do: identifier
  defp control_target_label(target) when is_binary(target), do: target
  defp control_target_label(target), do: inspect(target)

  @doc false
  @spec control_crash_summary(term(), term(), term()) :: term()
  def control_crash_summary(:error, reason, stacktrace) do
    :error
    |> Exception.normalize(reason, stacktrace)
    |> Exception.message()
    |> String.slice(0, 300)
  end

  def control_crash_summary(kind, reason, _stacktrace), do: "#{kind}: #{inspect(reason, limit: 20, printable_limit: 200)}"

  @spec request_control_call(State.t(), String.t(), :pause | :resume, pos_integer()) ::
          {:reply, {:ok, pos_integer()} | {:error, term()}, State.t()}
  # Global pause blocks individual resumes, but operators can still pause a
  # running worker as an explicit containment action.
  def request_control_call(%State{} = state, issue_identifier, :resume, request_id)
      when effective_paused?(state) and is_binary(issue_identifier) and is_integer(request_id) and request_id > 0 do
    {:reply, {:error, :globally_paused}, state}
  end

  def request_control_call(%State{} = state, issue_identifier, action, request_id)
      when is_binary(issue_identifier) and action in [:pause, :resume] and is_integer(request_id) and request_id > 0 do
    guard_control_call(state, action, issue_identifier, fn ->
      request_running_control(state, issue_identifier, action, request_id)
    end)
  end

  defp request_running_control(state, issue_identifier, action, request_id) do
    case State.find_running_by_identifier(state.running, issue_identifier) do
      running_entry when is_map(running_entry) ->
        {reply, state} = submit_running_control(state, running_entry, issue_identifier, action, request_id)
        {:reply, reply, state}

      nil ->
        {:reply, {:error, :no_running_agent}, state}
    end
  end

  defp submit_running_control(state, entry, identifier, action, request_id) do
    cond do
      ControlLifecycle.get(state.control_lifecycle, request_id) ->
        ControlRequest.submit_control_request(state, entry, identifier, action, :operator, request_id)

      QueuedResumes.id_conflicts?(state, entry, action, request_id) ->
        {{:error, :control_request_conflict}, state}

      action == :pause ->
        state |> QueuedResumes.clear(entry) |> ControlRequest.submit_control_request(entry, identifier, :pause, :operator, request_id)

      action == :resume ->
        QueuedResumes.request(state, entry, request_id)
    end
  end

  @spec control_lifecycle_call(State.t(), String.t()) :: {:reply, {:ok, map()} | {:error, term()}, State.t()}
  def control_lifecycle_call(%State{} = state, issue_identifier) do
    case State.find_running_by_identifier(state.running, issue_identifier) do
      %{issue: %{id: issue_id}} ->
        history = ControlLifecycle.history(state.control_lifecycle, issue_id)

        projection = %{
          current_pending:
            case ControlLifecycle.current_pending(state.control_lifecycle, issue_id) do
              nil -> nil
              request -> ControlLifecycle.event_payload(request)
            end,
          history: Enum.map(history, &ControlLifecycle.event_payload/1)
        }

        {:reply, {:ok, projection}, state}

      _ ->
        {:reply, {:error, :no_running_agent}, state}
    end
  end

  @doc false
  @spec expire_pending_controls(State.t(), DateTime.t(), non_neg_integer()) :: State.t()
  def expire_pending_controls(%State{} = state, %DateTime{} = now, timeout_ms)
      when is_integer(timeout_ms) and timeout_ms >= 0 do
    {expired, lifecycle} = ControlLifecycle.expire_due(state.control_lifecycle, timeout_ms, now: now)

    if expired == [] do
      state
    else
      state = %{state | control_lifecycle: lifecycle} |> ControlRequest.persist_control_lifecycle()

      Enum.each(expired, &publish_expired_control(state, &1))

      Enum.reduce(expired, state, &PauseResume.drop_stale_pending_pause_reason(&2, &1.issue_id))
    end
  end

  defp publish_expired_control(state, request) do
    case Map.get(state.running, request.issue_id) do
      %{identifier: identifier} when is_binary(identifier) -> ControlRequest.publish_control_lifecycle(identifier, request)
      _ -> :ok
    end
  end
end
