defmodule Aiur.Orchestrator.WaitingReason.Dispatch do
  @moduledoc "Operator-facing descriptions of the dispatch verdict already observed by the daemon."

  alias Aiur.Orchestrator.{DispatchPolicy, PauseGuard, State}

  @store_release "Store recovers or the ten-minute outage limit expires"

  # Each entry carries kind, next actor, and the event the existing gate waits for.
  # Bookkeeping entries identify work already in flight and contribute no gate.
  @reasons %{
    invalid_issue: {:needs_person, "Planner", "Correct the ticket fields"},
    epic: {:needs_person, "Planner", "Queue an actionable child ticket"},
    contradictory_state_labels: {:needs_person, "Dispatcher", "Reconcile the tracker labels"},
    not_routable: {:needs_person, "Planner", "Assign the ticket to a routable worker"},
    unauthorized: {:needs_person, "Operator", "A trusted actor applies the dispatch label"},
    authorization_deferred: {:retry_backoff, "Dispatcher", "Dispatch authorization is rechecked"},
    waiting_state: {:needs_person, "Operator", "The tracker state changes"},
    paused: {:operator_hold, "Operator", "Remove the pause override"},
    parked: {:operator_hold, "Planner", "Unpark the ticket"},
    executor_owned: {:operator_hold, "Executor", "The Executor releases the ticket"},
    design_required: {:design_approval, "Operator", "Add an approved design and its link"},
    spend_cap_exhausted: {:spend_cap, "Operator", "The exhaustion transition moves the ticket out of todo"},
    spend_cap_settled: {:spend_cap, "Operator", "A cap under a new reservation id replaces the settled cap"},
    spend_cap_unavailable: {:spend_cap, "Dispatcher", @store_release},
    inactive_state: {:needs_person, "Planner", "Move the ticket to a dispatchable state"},
    no_agent_work_state: {:needs_person, "Planner", "Move the ticket to a dispatchable state"},
    terminal_state: {:needs_person, "Planner", "Reopen and queue the ticket"},
    dependency: {:dependency, "Blocker ticket", "The blocker reaches its configured start trigger"},
    build_queue_hold: {:operator_hold, "Build queue", "The build queue promotes the ticket"},
    blocked_on_decision: {:decision, "Command recipient", "Answer, dismiss, or expire the blocking Command"},
    decision_store_unavailable: {:decision, "Dispatcher", @store_release},
    already_running: {:bookkeeping, "Agent", "The current turn ends"},
    auto_resume_pending: {:bookkeeping, "Dispatcher", "The scheduled resume is processed"},
    retry_backoff: {:retry_backoff, "Dispatcher", "The scheduled retry is due"},
    claim_churn_backoff: {:retry_backoff, "Dispatcher", "The claim churn backoff expires"},
    empty_dispatch_hold: {:needs_person, "Executor", "The Executor reviews the held ticket and relabels it"},
    dispatch_pending: {:bookkeeping, "Dispatcher", "The pending dispatch task finishes"},
    model_fallback_waiting: {:bookkeeping, "Dispatcher", "Model fallback completes"},
    workspace_ownership_waiting: {:bookkeeping, "Dispatcher", "Workspace ownership is released"},
    workspace_bootstrap_failure: {:bookkeeping, "Operator", "Resolve the bootstrap failure and requeue"},
    claimed_without_runtime: {:bookkeeping, "Dispatcher", "The previous claim is reconciled"},
    queue_set_order: {:operator_hold, "Build queue", "The earlier queue set starts"},
    queue_share_yielded: {:fleet, "Build queue", "A queue set's share becomes available"},
    queue_share_full: {:fleet, "Build queue", "A queue slot frees"},
    queue_share_group_full: {:fleet, "Build queue", "A queue set slot frees"},
    queue_share_broker_timeout: {:retry_backoff, "Build queue", "The queue share broker responds"},
    optimistic_share: {:fleet, "Dispatcher", "An optimistic slot frees"},
    reserved_slot: {:fleet, "Dispatcher", "A slot frees beyond those held for labelled tickets"},
    worker_capacity: {:fleet, "Dispatcher", "A worker slot frees"},
    fleet_capacity: {:fleet, "Dispatcher", "A fleet slot frees"},
    machine_capacity: {:fleet, "Dispatcher", "A machine slot frees"},
    globally_paused: {:fleet, "Operator", "Resume dispatch"},
    tracker_preflight: {:fleet, "Dispatcher", "Tracker preflight succeeds"},
    prewarm: {:fleet, "Dispatcher", "Prewarm completes or its watchdog releases dispatch"},
    provider: {:fleet, "Dispatcher", "An authorized provider becomes available"},
    github_quota: {:fleet, "Dispatcher", "GitHub quota recovers"},
    host_pressure: {:fleet, "Host", "Host pressure clears"},
    latched_lifetime: {:needs_person, "Operator", "Reset the lifetime dispatch budget"},
    workspace_retained: {:needs_person, "Operator", "Release the retained workspace"},
    higher_priority_pending: {:bookkeeping, "Dispatcher", "The higher-priority dispatch completes"},
    orchestrator_backlog: {:bookkeeping, "Dispatcher", "The orchestrator resumes the batch"},
    stale_load_sample: {:bookkeeping, "Dispatcher", "A fresh capacity sample arrives"},
    dependency_recheck: {:dependency, "Dispatcher", "Verify the blocker evidence"},
    dependency_hydration_failed: {:retry_backoff, "Dispatcher", "Read the blocker evidence successfully"},
    tracker_revalidation_failed: {:retry_backoff, "Dispatcher", "Revalidate the ticket successfully"},
    missing_after_revalidation: {:needs_person, "Planner", "Restore or requeue the tracker ticket"},
    dispatch_input_changed: {:bookkeeping, "Dispatcher", "Run selection on the new ticket evidence"},
    preferred_worker_unavailable: {:fleet, "Dispatcher", "The preferred worker becomes available"},
    capacity_held: {:fleet, "Dispatcher", "Admission capacity becomes available"},
    capacity_denied: {:fleet, "Dispatcher", "Admission capacity becomes available"},
    machine_grant: {:fleet, "Dispatcher", "The machine receives a slot grant"},
    placement: {:operator_hold, "Owning gateway", "Gateway placement is resolved"},
    shared_lease_held: {:operator_hold, "Owning gateway", "The lease is released"},
    ownership_not_owner: {:operator_hold, "Owning gateway", "The owner releases the ticket"},
    ownership_unknown: {:retry_backoff, "Dispatcher", "Refresh ownership evidence"},
    ownership_ambiguous: {:needs_person, "Operator", "Resolve the ownership conflict"},
    instance_ownership_unavailable: {:retry_backoff, "Dispatcher", "The ownership store recovers"},
    github_budget_hold: {:fleet, "Dispatcher", "GitHub budget allows the read"},
    changes_requested: {:changes_requested, "Agent", "Address the review findings"},
    ci_red: {:ci_red, "CI", "Required checks pass"},
    pr_body: {:pr_body, "Agent", "Update the PR body and its evidence"},
    conflict: {:conflict, "Agent", "Resolve the merge conflict"},
    unknown: {:bookkeeping, "Dispatcher", "The next dispatch evaluation identifies the hold"}
  }

  @type classification :: {atom(), String.t(), String.t()}

  @spec classify(term()) :: {:ok, classification()} | :error
  def classify({:waiting_state, "ci-wait"}), do: {:ok, {:retry_backoff, "CI", "Required checks complete"}}
  def classify({:waiting_state, "human-review"}), do: {:ok, {:operator_hold, "Reviewer", "Review completes"}}
  def classify({reason, _detail}), do: classify(reason)
  def classify(reason), do: Map.fetch(@reasons, reason)

  @spec for_row(map(), State.t(), DateTime.t()) :: map() | nil
  def for_row(%{lifecycle_status: "deferred", waiting_reason: waiting} = row, state, _now)
      when waiting in [:waiting_for_dependency, :waiting_for_human] do
    reason = decision_reason(fallback(waiting), state.blocked_ticket_ids)
    wait(row, reason, nil)
  end

  def for_row(%{tracker_state: tracker_state, issue_id: id} = row, state, now) do
    if DispatchPolicy.normalize_issue_state(tracker_state) == "todo" do
      {reason, since} = observed(row, state, id, now)
      wait(row, reason, since)
    end
  end

  def for_row(_row, _state, _now), do: nil

  defp wait(row, reason, since) do
    {kind, owner, release} = classification(reason)
    %{kind: kind, owner: owner(row, reason, owner), since: since, release: release, reason: reason_code(reason), gate?: kind != :bookkeeping}
  end

  defp reason_code(reason) when is_tuple(reason) and tuple_size(reason) > 0, do: reason_code(elem(reason, 0))
  defp reason_code(reason) when is_atom(reason), do: reason
  defp reason_code(_reason), do: :unknown

  defp classification(reason) do
    case classify(reason) do
      {:ok, classification} -> classification
      :error -> Map.fetch!(@reasons, :unknown)
    end
  end

  defp owner(%{executor_owner: owner}, :executor_owned, _default) when is_binary(owner), do: owner
  defp owner(_row, _reason, default), do: default

  defp observed(%{work_state: :retrying} = row, _state, _id, _now),
    do: {if(row[:tracker_paused], do: :paused, else: :retry_backoff), row[:last_failure_at]}

  defp observed(row, state, id, now) do
    case fleet_hold(state, now) do
      nil ->
        reason = row[:dispatch_decline_reason] || fallback(row[:waiting_reason])

        since =
          case state.dispatch_decline_since[id] do
            {^reason, first_observed} -> first_observed
            _ -> nil
          end

        {decision_reason(reason, state.blocked_ticket_ids), since}

      fleet ->
        fleet
    end
  end

  defp decision_reason(:blocked_on_decision, :unavailable), do: :decision_store_unavailable
  defp decision_reason(reason, _blocked_ids), do: reason

  defp fallback(:waiting_for_dependency), do: :dependency
  defp fallback(:waiting_for_human), do: :blocked_on_decision
  defp fallback(:paused_operator), do: :paused
  defp fallback(:parked), do: :parked
  defp fallback(:latched_lifetime), do: :latched_lifetime
  defp fallback(:workspace_retained), do: :workspace_retained
  defp fallback(:backing_off), do: :unknown
  defp fallback(:queue_set_order), do: :queue_set_order
  defp fallback(:optimistic_share), do: :optimistic_share
  defp fallback(:reserved_slot), do: :reserved_slot
  defp fallback(:paused_transient), do: :auto_resume_pending
  defp fallback(:workspace_ownership_waiting), do: :workspace_ownership_waiting
  defp fallback(_waiting), do: :unknown

  defp fleet_signal(signal) when signal in [:provider, :github_quota], do: signal
  defp fleet_signal(signal) when signal in [:memory, :disk, :file_descriptors, :load, :cpu_pressure, :run_queue], do: :host_pressure
  defp fleet_signal(:envelope), do: :fleet_capacity
  defp fleet_signal(_signal), do: :unknown

  defp monotonic_since(nil, _now), do: nil
  defp monotonic_since(since, now), do: DateTime.add(now, -max(0, System.monotonic_time(:millisecond) - since), :millisecond)

  @spec render(map() | nil) :: String.t() | nil
  def render(%{kind: kind, owner: owner, since: since, release: release}) do
    since = if match?(%DateTime{}, since), do: DateTime.to_iso8601(since), else: "unknown"
    "#{kind} · #{owner} · since #{since} · release: #{release}"
  end

  def render(nil), do: nil

  @doc "The fleet-wide hold that outranks per-ticket declines, with when it began."
  @spec fleet_hold(State.t(), DateTime.t()) :: {term(), DateTime.t() | nil} | nil
  def fleet_hold(state, now) do
    cond do
      PauseGuard.paused?(state) -> {:globally_paused, state.global_pause[:paused_at]}
      hold = state.dispatch_hold -> {hold.reason, monotonic_since(hold.held_since_ms, now)}
      since = state.prewarm_hold_since_ms -> {:prewarm, monotonic_since(since, now)}
      hold = state.capacity_hold -> {fleet_signal(hold[:signal]), monotonic_since(hold[:held_since_ms], now)}
      true -> nil
    end
  end
end
