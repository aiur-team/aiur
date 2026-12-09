defmodule Aiur.Orchestrator.BuildQueueClaimProbe do
  @moduledoc "Reads ownership in the orchestrator's serialized dispatch process."

  @behaviour Aiur.BuildQueue.ClaimProbe

  alias Aiur.BuildQueue.{ClaimProbe, Hints}
  alias Aiur.GitHub.HoldPressure
  alias Aiur.Orchestrator
  alias Aiur.Orchestrator.{AuthorizationDecline, DispatchCandidates, DispatchPolicy, IssueSync, OptimisticLedger, QueueSetSlots, State, WaitingReason}

  @impl true
  def next_set, do: next_set(Aiur.Project.whereis(Aiur.Orchestrator))

  @doc false
  @spec next_set(State.t() | GenServer.server()) :: ClaimProbe.next_set()
  def next_set(%State{} = state) do
    issues = Map.values(state.last_polled_issues)
    ordered = DispatchCandidates.order(issues, DispatchPolicy.terminal_state_set(), issues)
    candidate = Enum.find(ordered, &DispatchPolicy.should_dispatch_issue?(&1, state))
    snapshot = Hints.sets()
    member = candidate && snapshot && snapshot.members[candidate.id]
    {:ok, if(member, do: member.set_id)}
  end

  def next_set(server) do
    GenServer.call(server, :build_queue_next_set, 1_000)
  catch
    :exit, _ -> :unavailable
  end

  @impl true
  def status(ids), do: status(Aiur.Project.whereis(Aiur.Orchestrator), ids)

  @impl true
  def declines(ids), do: declines(Aiur.Project.whereis(Aiur.Orchestrator), ids)

  @doc false
  @spec declines(State.t() | GenServer.server(), [String.t()]) :: ClaimProbe.declines()
  def declines(%State{} = state, ids) do
    case WaitingReason.Dispatch.fleet_hold(state, DateTime.utc_now()) do
      {reason, _since} -> Map.new(ids, &{&1, code(reason)})
      nil -> Map.new(ids, &{&1, ticket_decline(state, &1)})
    end
  end

  def declines(server, ids) when is_list(ids) do
    GenServer.call(server, {:build_queue_declines, ids}, 1_000)
  catch
    :exit, _ -> :unavailable
  end

  @impl true
  def budget_holds, do: HoldPressure.active()

  @impl true
  def optimistic_records, do: OptimisticLedger.open_records()

  @doc false
  @spec status(GenServer.server(), [String.t()]) :: ClaimProbe.result()
  def status(server, ids) when is_list(ids) do
    GenServer.call(server, {:build_queue_claim_status, ids}, 1_000)
  catch
    :exit, _ -> :unavailable
  end

  @impl true
  def notify_demand(ids), do: notify_demand(Aiur.Project.whereis(Aiur.Orchestrator), ids)

  @doc false
  @spec notify_demand(GenServer.server(), [String.t()]) :: :ok | :unavailable
  def notify_demand(server, ids) when is_list(ids) do
    case Orchestrator.note_queued_demand(server, ids) do
      :unavailable -> :unavailable
      receipt when is_map(receipt) -> :ok
    end
  end

  @doc false
  @spec classify(State.t(), String.t()) :: ClaimProbe.claim_status()
  def classify(%State{} = state, id) do
    if IssueSync.owned_or_scheduled?(state, id) do
      :claimed
    else
      case Map.get(state.last_polled_issues, id) do
        %{dispatch_authorization: :deferred} -> :authorization_pending
        _ -> classify_decline(state, id)
      end
    end
  end

  # Unlike `classify/2`, an owned ticket keeps its recorded reason here.
  defp ticket_decline(state, id) do
    cond do
      reason = state.dispatch_declines[id] -> code(reason)
      IssueSync.owned_or_scheduled?(state, id) -> "claimed_or_scheduled"
      true -> nil
    end
  end

  # Declines are atoms or tagged tuples of any size.
  defp code({:stale_after_revalidation, reason}), do: code(reason)
  defp code(reason) when is_tuple(reason), do: code(elem(reason, 0))
  defp code(reason), do: to_string(reason)

  defp classify_decline(state, id) do
    case AuthorizationDecline.kind(Map.get(state.dispatch_declines, id)) do
      :unauthorized -> {:declined, :unauthorized}
      :authorization_deferred -> :authorization_pending
      nil -> :unclaimed
      :queue_set_order -> {:declined, {:queue_set_order, QueueSetSlots.waiting(id, state)}}
      reason -> {:declined, reason}
    end
  end
end
