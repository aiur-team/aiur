defmodule Aiur.DecisionStore.StalledRootEpisodes do
  @moduledoc false

  alias Aiur.{Decision, DecisionCommandType, DecisionValidation}
  alias Aiur.DecisionStore.Persistence

  @spec current(Decision.t(), %{String.t() => Decision.t()}, atom()) :: Decision.t()
  def current(decision, current, mode) do
    if mode in [:create, :update, :recover] and DecisionCommandType.stalled_root?(decision),
      do: next_episode(decision, current),
      else: decision
  end

  # The journal preserves each predecessor and its recovery fact. The successor
  # keeps the root source key and gets its own answers and routing history.
  defp next_episode(decision, current) do
    case Map.get(current, decision.decision_id) do
      %{stalled_root_recovered?: true} ->
        hash = DecisionValidation.content_hash(%{stalled_root_predecessor: decision.decision_id})
        next_id = "dec_" <> binary_part(hash, 0, 16)
        next_episode(%{decision | decision_id: next_id}, current)

      _ ->
        decision
    end
  end

  @spec recover(Decision.t(), map()) :: term()
  def recover(decision, state) do
    with %Decision{} = existing <- Map.get(state.current, decision.decision_id),
         true <- DecisionCommandType.stalled_root?(decision) and DecisionCommandType.stalled_root?(existing) do
      persist_recovery(existing, state)
    else
      nil -> {:reply, {:ok, :noop}, state}
      false -> {:reply, {:error, {:conflict, :not_stalled_root}}, state}
    end
  end

  defp persist_recovery(decision, state) do
    data = DecisionCommandType.stalled_root_recovery_data()
    type = recovery_event(decision.decision_status)

    case Persistence.build_and_persist_event(type, decision, data, DateTime.utc_now(), state) do
      {:ok, next_state, updated} -> {:reply, {:ok, %{status: :accepted, decision: updated}}, next_state}
      {:error, reason} -> {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
    end
  end

  # Older readers can project ordinary moot for these statuses. For an already
  # answered or dismissed Command they retain the recovery event opaquely.
  defp recovery_event(status) when status in [:open, :deferred, :moot], do: :decision_mooted
  defp recovery_event(_status), do: :stalled_root_recovered
end
