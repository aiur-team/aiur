defmodule Aiur.Orchestrator.DispatchOutcome do
  @moduledoc "Records empty dispatch cycles without guessing a cause."

  alias Aiur.Orchestrator.{AuthorizationDecline, DependencyGate, DispatchPolicy, Slots, State, UnlabelledSupply}

  @doc """
  Records whether a finished dispatch cycle left ready tickets unstarted with
  free slots, and why.

  `stop_reason` names why the candidate batch ended before it reached every
  ticket (`:orchestrator_backlog`, `:stale_load_sample`). A ticket the batch
  never reached has no decline of its own, so it carries that reason instead of
  `:unknown` (#3683).
  """
  @spec record(State.t(), State.t(), [Aiur.Issue.t()], (String.t() -> term()), atom() | nil) :: State.t()
  def record(before, after_cycle, issues, log_fun, stop_reason \\ nil) do
    ready = Enum.filter(issues, &ready?(&1, before))
    UnlabelledSupply.observe(after_cycle, ready)
    declines = ticket_declines(after_cycle, issues, stop_reason)
    after_cycle = %{after_cycle | dispatch_declines: declines, dispatch_decline_since: since(before, declines)}

    if ready != [] and Slots.available_slots(after_cycle) > 0 and
         not Enum.any?(ready, &Map.has_key?(after_cycle.running, &1.id)) and is_nil(after_cycle.capacity_hold) do
      hold = %{
        reasons: reasons(after_cycle, ready, stop_reason),
        candidates: length(ready),
        measured_at: DateTime.utc_now()
      }

      identities = Enum.map(ready, &%{issue_id: &1.id, issue_identifier: &1.identifier})
      log_fun.("orchestrator.dispatch outcome=empty despite free slots hold=#{inspect(hold)} issues=#{inspect(identities)}")
      %{after_cycle | dispatch_selection_hold: hold}
    else
      %{after_cycle | dispatch_selection_hold: nil}
    end
  end

  defp since(before, declines) do
    now = DateTime.utc_now()

    Map.new(declines, fn {id, reason} ->
      case before.dispatch_decline_since[id] do
        {^reason, _since} = episode -> {id, episode}
        _other -> {id, {reason, now}}
      end
    end)
  end

  defp ready?(issue, state) do
    hydrated = DependencyGate.cached_issue(issue)

    DispatchPolicy.candidate_issue?(hydrated, DispatchPolicy.active_state_set(), DispatchPolicy.terminal_state_set()) and
      DispatchPolicy.dispatch_decision(hydrated, state) == :dispatch and
      not Map.has_key?(state.running, issue.id)
  end

  defp selection_reason(issue, state, stop_reason) do
    case DispatchPolicy.dispatch_decision(DependencyGate.cached_issue(issue), state) do
      {:skip, reason} -> AuthorizationDecline.attach(reason, issue)
      :dispatch -> selection_stop_reason(issue, state, stop_reason)
    end
  end

  defp selection_stop_reason(issue, state, nil) do
    if MapSet.member?(state.model_fallback_waiting, issue.id), do: :model_fallback_waiting, else: :unknown
  end

  defp selection_stop_reason(_issue, _state, :no_slots), do: :fleet_capacity
  defp selection_stop_reason(_issue, _state, stop_reason), do: stop_reason

  defp reasons(state, ready, stop_reason) do
    gates = Enum.map(state.dispatch_capacity_constraints, & &1.kind)
    declines = Enum.map(ready, &Map.get(state.dispatch_declines, &1.id, selection_reason(&1, state, stop_reason)))
    if gates == [], do: Enum.uniq(declines), else: Enum.uniq(gates)
  end

  defp ticket_declines(state, issues, stop_reason) do
    # A running ticket was dispatched, not declined (dispatch_decision reports it :already_running).
    issues
    |> Enum.reject(&Map.has_key?(state.running, &1.id))
    |> Map.new(fn issue ->
      prior = Map.get(state.dispatch_declines, issue.id)
      reason = decline_for_cycle(issue, state, stop_reason, prior)
      if prior != reason, do: AuthorizationDecline.log(reason, issue)
      {issue.id, reason}
    end)
  end

  defp decline_for_cycle(issue, state, :no_slots, _prior), do: selection_reason(issue, state, :no_slots)
  defp decline_for_cycle(issue, state, stop_reason, nil), do: selection_reason(issue, state, stop_reason)
  defp decline_for_cycle(_issue, _state, _stop_reason, prior), do: prior
end
