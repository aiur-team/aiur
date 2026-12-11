defmodule Aiur.Orchestrator.PauseResume.QueuedResumes do
  @moduledoc false

  alias Aiur.Issue
  alias Aiur.Orchestrator.{DispatchPolicy, Lifecycle, MachineGrant, PausedReservations, PauseGuard, Slots, State}
  alias Aiur.Orchestrator.PauseResume.{ControlRequest, Resume}
  alias Aiur.Orchestrator.QueueShare, as: Share

  @spec request(State.t(), map(), pos_integer() | nil) :: {term(), State.t()}
  def request(state, entry, request_id \\ nil) do
    {reply, next} = attempt(state, entry, request_id)

    if capacity_wait?(reply) and eligible?(entry) do
      enqueued_at = get_in(entry, [:slot_resume, :enqueued_at]) || System.monotonic_time()
      queued = Map.put(entry, :slot_resume, %{request_id: request_id, enqueued_at: enqueued_at})
      {{:ok, request_id || :pending}, next |> put_entry(queued) |> Lifecycle.wake_tick()}
    else
      {reply, clear(next, entry)}
    end
  end

  @spec drain(State.t(), [Issue.t()]) :: State.t()
  def drain(state, refreshed_issues) do
    if PauseGuard.paused?(state) do
      state
    else
      refreshed_issues
      |> Enum.flat_map(&fresh_queued_entry(state, &1))
      |> Enum.sort_by(& &1.slot_resume.enqueued_at)
      |> Enum.reduce_while(state, &resume_queued/2)
    end
  end

  defp fresh_queued_entry(state, observed_issue) do
    case Map.get(state.running, observed_issue.id) do
      %{slot_resume: %{}, issue: ^observed_issue} = entry -> [entry]
      _ -> []
    end
  end

  defp resume_queued(entry, state) do
    if eligible?(entry) do
      {reply, next} = attempt(state, entry, entry.slot_resume.request_id)
      finish_attempt(reply, next, entry)
    else
      {:cont, clear(state, entry)}
    end
  end

  defp finish_attempt({:error, {:machine_grant, reason}}, state, _) when reason in [:broker_timeout, :machine_full, :project_full],
    do: {:halt, state}

  defp finish_attempt({:error, reason}, state, _) when reason in [:queue_share_broker_timeout, :queue_share_full], do: {:halt, state}

  defp finish_attempt({:error, :control_id_unavailable}, state, _entry), do: {:halt, state}

  defp finish_attempt(reply, state, entry) do
    next = if capacity_wait?(reply), do: state, else: clear(state, entry)
    {:cont, next}
  end

  defp attempt(state, entry, nil), do: Resume.resume_paused_issue(state, entry)
  defp attempt(state, entry, request_id), do: ControlRequest.submit_resume_control_request(state, entry, :operator, request_id)

  @spec id_conflicts?(State.t(), term(), :pause | :resume, pos_integer()) :: boolean()
  def id_conflicts?(state, entry, action, request_id) do
    Enum.any?(state.running, fn
      {id, %{slot_resume: %{request_id: ^request_id}}} -> action == :pause or id != get_in(entry, [:issue, Access.key(:id)])
      _ -> false
    end)
  end

  @spec ready?(State.t(), map()) :: boolean()
  def ready?(state, entry) do
    Map.has_key?(entry, :slot_resume) and eligible?(entry) and
      Slots.resume_worker_slot_available?(state, Map.get(entry, :worker_host), entry.issue.id)
  end

  defp eligible?(%{issue: %Issue{} = issue} = entry) do
    State.live_worker?(entry) and State.paused_running_entry?(entry) and PausedReservations.expired?(entry) and
      DispatchPolicy.issue_dispatch_authorized?(issue) and not DispatchPolicy.issue_dispatch_authorization_deferred?(issue) and
      not (Issue.paused?(issue) or Issue.held?(issue) or Map.get(entry, :operator_parked) == true)
  end

  defp eligible?(_entry), do: false

  @spec clear(State.t(), term()) :: State.t()
  def clear(state, %{issue: %{id: id}}), do: clear(state, id)

  def clear(state, id) do
    case Map.get(state.running, id) do
      %{slot_resume: _} = entry -> put_entry(state, Map.delete(entry, :slot_resume))
      _ -> state
    end
  end

  @spec resume_with_grant(State.t(), map(), (-> {term(), State.t()})) :: {term(), State.t()}
  def resume_with_grant(state, entry, resume) do
    if PausedReservations.expired?(entry) do
      :ok = Share.sync(state)

      case Share.acquire(entry.issue, state) do
        :ok -> resume_with_machine_grant(state, entry, resume)
        {:error, reason} -> {{:error, reason}, state}
      end
    else
      resume.()
    end
  end

  defp resume_with_machine_grant(state, entry, resume) do
    case MachineGrant.acquire(entry.issue.id, MachineGrant.feature(entry.issue), true) do
      :ok ->
        run_with_grant(resume)

      {:error, reason} ->
        :ok = Share.sync(state)
        {{:error, {:machine_grant, reason}}, state}
    end
  end

  defp run_with_grant(resume) do
    {reply, next} = resume.()
    :ok = MachineGrant.sync(next)
    {reply, next}
  end

  defp capacity_wait?({:error, reason})
       when reason in [:max_concurrent_agents_reached, :no_worker_capacity, :queue_share_full, :queue_share_group_full, :queue_share_yielded, :queue_share_broker_timeout], do: true

  defp capacity_wait?({:error, {:machine_grant, _}}), do: true
  defp capacity_wait?({:error, {:max_concurrent_agents_reached, _}}), do: true
  defp capacity_wait?(_reply), do: false

  defp put_entry(state, entry), do: Resume.put_running_entry(state, entry.issue.id, entry)
end
