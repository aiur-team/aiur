defmodule Aiur.Orchestrator.PauseResume.QueuedResumes do
  @moduledoc false

  alias Aiur.Issue
  alias Aiur.Orchestrator.{DispatchPolicy, Lifecycle, MachineGrant, PauseGuard, PausedReservations, Slots, State}
  alias Aiur.Orchestrator.PauseResume.Resume

  @spec request(State.t(), map()) :: {term(), State.t()}
  def request(state, entry) do
    {reply, next} = Resume.resume_paused_issue(state, entry)

    if capacity_wait?(reply) and eligible?(entry) do
      queued = Map.put_new(entry, :slot_resume_queued_at, System.monotonic_time())
      {{:ok, :pending}, next |> put_entry(queued) |> Lifecycle.wake_tick()}
    else
      {reply, clear(next, entry.issue.id)}
    end
  end

  @spec drain(State.t()) :: State.t()
  def drain(state) do
    if PauseGuard.paused?(state) do
      state
    else
      state.running
      |> Map.values()
      |> Enum.filter(&Map.has_key?(&1, :slot_resume_queued_at))
      |> Enum.sort_by(& &1.slot_resume_queued_at)
      |> Enum.reduce(state, &resume_queued/2)
    end
  end

  defp resume_queued(entry, state) do
    if eligible?(entry) do
      {reply, next} = Resume.resume_paused_issue(state, entry)
      if capacity_wait?(reply), do: next, else: clear(next, entry.issue.id)
    else
      clear(state, entry.issue.id)
    end
  end

  @spec ready?(State.t(), map()) :: boolean()
  def ready?(state, entry) do
    Map.has_key?(entry, :slot_resume_queued_at) and eligible?(entry) and
      DispatchPolicy.state_slots_available?(entry.issue, state) and
      Slots.resume_worker_slot_available?(state, Map.get(entry, :worker_host))
  end

  defp eligible?(%{issue: %Issue{} = issue} = entry) do
    State.live_worker?(entry) and State.paused_running_entry?(entry) and PausedReservations.expired?(entry) and
      not (Issue.paused?(issue) or Issue.held?(issue) or Map.get(entry, :operator_parked) == true)
  end

  defp eligible?(_entry), do: false

  @spec clear(State.t(), term()) :: State.t()
  def clear(state, id) do
    case Map.get(state.running, id) do
      %{slot_resume_queued_at: _} = entry -> put_entry(state, Map.delete(entry, :slot_resume_queued_at))
      _ -> state
    end
  end

  @spec resume_with_grant(State.t(), map(), (-> {term(), State.t()})) :: {term(), State.t()}
  def resume_with_grant(state, entry, resume) do
    if PausedReservations.expired?(entry) do
      case MachineGrant.acquire(entry.issue.id, MachineGrant.feature(entry.issue), true) do
        :ok -> run_with_grant(resume)
        {:error, _reason} -> {{:error, :machine_capacity_reached}, state}
      end
    else
      resume.()
    end
  end

  defp run_with_grant(resume) do
    {reply, next} = resume.()
    :ok = MachineGrant.sync(next)
    {reply, next}
  end

  defp capacity_wait?({:error, reason}) when reason in [:max_concurrent_agents_reached, :no_worker_capacity, :machine_capacity_reached], do: true
  defp capacity_wait?({:error, {:state_concurrency_limit_reached, _}}), do: true
  defp capacity_wait?({:error, {:max_concurrent_agents_reached, _}}), do: true
  defp capacity_wait?(_reply), do: false

  defp put_entry(state, entry), do: Resume.put_running_entry(state, entry.issue.id, entry)
end
