defmodule Aiur.Orchestrator.Dispatcher.SharedLeaseDispatch do
  @moduledoc false

  require Logger

  alias Aiur.CodingAgent
  alias Aiur.CodingAgent.{CapacityGate, UsageFloorGate}
  alias Aiur.Gateway.Capabilities
  alias Aiur.Handoff
  alias Aiur.Instance
  alias Aiur.Instance.DispatchClaim
  alias Aiur.Instance.Identity
  alias Aiur.Instance.LeaseStore
  alias Aiur.Issue
  alias Aiur.ModelAvailability
  alias Aiur.Orchestrator.Dispatcher.Budgets
  alias Aiur.Orchestrator.Dispatcher.BudgetTrip
  alias Aiur.Orchestrator.Dispatcher.Candidates
  alias Aiur.Orchestrator.Dispatcher.ClaimChurn
  alias Aiur.Orchestrator.Dispatcher.EmptyDispatch
  alias Aiur.Orchestrator.Dispatcher.OwnershipReadBackoff
  alias Aiur.Orchestrator.Dispatcher.Selection
  alias Aiur.Orchestrator.{DispatchPolicy, HostedModeCheck, OptimisticDispatch, PauseGuard, Reconciler, Slots, State, TrackerTasks}
  alias Aiur.Orchestrator.DispatchPolicy.Overlap
  alias Aiur.Ownership.Fence
  alias Aiur.Ownership.LabelHold
  alias Aiur.Signal
  alias Aiur.Toolchain
  alias Aiur.WorkflowEngine.StageRoute

  @spec dispatch(State.t(), Issue.t(), term(), term(), keyword(), function()) :: State.t()
  def dispatch(state, issue, attempt, worker_host, opts, dispatch_to_worker) do
    overlap = Overlap.dispatch_decision(issue, state.running)

    cond do
      overlap != :dispatch -> Candidates.emit_dispatch_attempt_decline(state, issue, elem(overlap, 1), false)
      ClaimChurn.holding?(state, issue.id) -> Candidates.emit_dispatch_attempt_decline(state, issue, :claim_churn_backoff, false)
      OwnershipReadBackoff.holding?(ownership_reads(state), issue.id) -> Candidates.emit_dispatch_attempt_decline(state, issue, :ownership_unknown, false)
      TrackerTasks.running?(state, {:dispatch_ownership, issue.id}) -> state
      true -> prepare_admission(state, issue, {attempt, worker_host, opts, dispatch_to_worker})
    end
  end

  defp prepare_admission(state, issue, {_attempt, _host, opts, _dispatch} = launch) do
    case prepare_for_dispatch(state, issue, opts) do
      {:ready, prepared_state, selected_issue} ->
        admit_dispatch(prepared_state, issue, selected_issue, launch)

      {:hold, held_state} ->
        held_state

      {:declined, declined_state} ->
        declined_state
    end
  end

  @spec after_admission(State.t(), String.t(), (State.t() -> State.t())) :: State.t()
  def after_admission(state, id, finish) do
    key = {:dispatch_ownership, id}
    if TrackerTasks.running?(state, key), do: TrackerTasks.retain_completion(state, key, fn current, _ -> after_admission(current, id, finish) end), else: finish.(state)
  end

  defp admit_dispatch(state, issue, selected, {_attempt, _host, opts, _dispatch} = launch) do
    opts = Keyword.put(opts, :placement_slots, Slots.available_slots(state))
    fetch = fn -> fetch_admission(selected, opts) end
    expected = Reconciler.issue_input(state, issue.id)

    apply_result = fn current, result -> finish_current_admission(current, issue, selected, launch, expected, result) end

    if async_admission?(state, opts) and external_admission?(selected, opts) do
      TrackerTasks.start(state, {:dispatch_ownership, issue.id}, fetch, apply_result)
    else
      finish_admission(state, issue, selected, launch, fetch.())
    end
  end

  defp external_admission?(issue, opts) do
    ownership_on?(opts) or LeaseStore.configured?() or Keyword.has_key?(opts, :lease_claim_fun) or Capabilities.requirements(issue) != []
  end

  defp finish_current_admission(state, issue, selected, {_attempt, _host, opts, _dispatch} = launch, expected, {:admitted, owned, _, {:ok, _} = lease} = result) do
    overlap = Overlap.dispatch_decision(selected, state.running)

    cond do
      overlap != :dispatch ->
        finish_admission(discard_admission(state, selected, opts, owned, lease), issue, selected, launch, {:declined, elem(overlap, 1)})

      ClaimChurn.holding?(state, issue.id) ->
        finish_admission(discard_admission(state, selected, opts, owned, lease), issue, selected, launch, {:declined, :claim_churn_backoff})

      yields_to_priority?(state, issue, opts) ->
        finish_admission(discard_admission(state, selected, opts, owned, lease), issue, selected, launch, {:declined, :higher_priority_pending})

      admission_current?(state, selected, expected, opts) ->
        finish_admission(state, issue, selected, launch, result)

      true ->
        finish_admission(discard_admission(state, selected, opts, owned, lease), issue, selected, launch, {:declined, :dispatch_input_changed})
    end
  end

  defp finish_current_admission(state, issue, selected, launch, _expected, result),
    do: finish_admission(state, issue, selected, launch, result)

  defp yields_to_priority?(state, issue, opts) do
    if opts[:automatic_recovery] == true,
      do: Selection.recovery_yields?(state, issue),
      else: is_map(opts[:dispatch_skips]) and Selection.higher_attempt_pending?(state, issue)
  end

  defp admission_current?(state, issue, expected, opts) do
    Reconciler.issue_input(state, issue.id) == expected and
      not PauseGuard.paused?(state) and not Handoff.dispatch_held?() and
      not DispatchPolicy.blocked_on_decision?(issue, state.blocked_ticket_ids) and
      slots_available?(state, issue, opts[:async_ownership?])
  end

  defp slots_available?(state, _issue, :manual_resume), do: Slots.manual_active_slot_available?(state)
  defp slots_available?(state, issue, _mode), do: Slots.dispatch_slots_available?(issue, state)

  defp async_admission?(state, opts), do: opts[:async_ownership?] in [true, :manual_resume] and TrackerTasks.owner?(state)

  defp fetch_admission(issue, opts) do
    case ownership_eligibility(issue, opts) do
      {:eligible, live} ->
        opts = Keyword.put(opts, :placement_live_instances, live)
        # A denied ticket makes no ownership reads or writes (#7639).
        admit = Keyword.get(opts, :capacity_admit_fun, fn _ -> :admit end)

        with :admit <- admit.(issue),
             owned when owned == :disabled or elem(owned, 0) == :ok <- Aiur.Ownership.ensure_owned(issue, opts) do
          lease = acquire_lease(issue, opts)
          register_fence(issue, owned, lease)
          {:admitted, owned, opts, lease}
        end

      {{:ineligible, _reason}, _live} ->
        {:declined, :instance_not_owner}

      {{:unavailable, reason}, _live} ->
        {:declined, :instance_ownership_unavailable, reason}
    end
  end

  defp finish_admission(state, issue, selected, {_attempt, _host, opts, _dispatch} = launch, result) do
    reads = OwnershipReadBackoff.observe(ownership_reads(state), issue, result)
    next = apply_admission(put_in(state.dispatch_recovery[:ownership_reads], reads), issue, selected, launch, result)
    CapacityGate.started(selected.id, Map.get(next.running, selected.id), opts)
    next
  end

  defp apply_admission(state, issue, selected, {attempt, host, _opts, dispatch}, {:admitted, owned, opts, {:ok, lease}}) do
    next = dispatch_after_workspace_wait_or_thrash_check(state, selected, attempt, host, opts, dispatch)
    if MapSet.member?(next.claimed, selected.id), do: next, else: discard_admission(next, selected, opts, owned, {:ok, lease})
  rescue
    error ->
      state |> discard_admission(selected, opts, owned, {:ok, lease}) |> admission_unavailable(issue, :shared_lease_unavailable, error)
  end

  defp apply_admission(state, issue, _selected, _launch, {:admitted, _, _, {:error, :shared_lease_held}}),
    do: Candidates.emit_dispatch_attempt_decline(state, issue, :shared_lease_held, false)

  defp apply_admission(state, issue, _selected, _launch, {:admitted, _, _, {:error, {:shared_lease_unavailable, reason}}}),
    do: admission_unavailable(state, issue, :shared_lease_unavailable, reason)

  defp apply_admission(state, issue, _selected, _launch, result) do
    case result do
      {:deny, reason} -> Candidates.emit_dispatch_attempt_decline(state, issue, {:capacity_denied, reason}, false)
      {:declined, :not_owner, holder} -> Candidates.emit_dispatch_attempt_decline(state, issue, :ownership_not_owner, false, "held by " <> LabelHold.describe(holder))
      {:declined, :ambiguous, _} -> Candidates.emit_dispatch_attempt_decline(state, issue, :ownership_ambiguous, false)
      {:declined, :placement, reason} -> Candidates.emit_dispatch_attempt_decline(state, issue, {:placement, reason}, false)
      {:declined, reason} -> Candidates.emit_dispatch_attempt_decline(state, issue, reason, false)
      {:declined, :instance_ownership_unavailable, reason} -> admission_unavailable(state, issue, :instance_ownership_unavailable, reason)
      {:declined, :unknown, reason} -> admission_unavailable(state, issue, :ownership_unknown, reason)
      {:error, reason} -> admission_unavailable(state, issue, :ownership_unknown, reason)
    end
  end

  defp ownership_reads(state), do: Map.get(state.dispatch_recovery, :ownership_reads, %{})

  defp admission_unavailable(state, issue, decline, reason) do
    Logger.warning("Dispatch ownership unavailable (#{inspect(reason)}) for #{State.issue_context(issue)}; holding dispatch")
    # A double read failure has its own attention, raised once by `OwnershipReadBackoff`.
    attention? = is_nil(OwnershipReadBackoff.double_failure(reason))
    Candidates.emit_dispatch_attempt_decline(state, issue, decline, attention?, cause(decline, reason))
  end

  # The attention must say why a ticket is stuck, not only that its owner is unknown.
  defp cause(:ownership_unknown, reason), do: "ownership check failed: " <> String.slice(inspect(reason), 0, 200)
  defp cause(_decline, _reason), do: nil

  defp register_fence(issue, {:ok, record}, {:ok, _lease}), do: Fence.register(issue, record)
  defp register_fence(_issue, _ownership, _lease), do: :ok

  defp ownership_eligibility(issue, opts) do
    live_instances_fun = Keyword.get(opts, :ownership_live_instances_fun, &LeaseStore.list_live/0)

    case live_instances_fun.() do
      {:ok, live_instances} when is_list(live_instances) ->
        instance_id = Keyword.get_lazy(opts, :ownership_instance_id, &Identity.current/0)

        eligibility =
          issue
          |> Instance.eligible?(instance_id, live_instances)
          |> recheck_peer_owner(issue, instance_id, live_instances, opts)

        {eligibility, live_instances}

      {:error, :store_not_configured} ->
        if not ownership_on?(opts) and Instance.ownership_configured?(),
          do: {{:unavailable, :store_not_configured}, []},
          else: {:eligible, []}

      _ ->
        roster_unreadable(opts)
    end
  rescue
    _ -> roster_unreadable(opts)
  end

  # A peer's owns-rule must not beat a durable claim this gateway holds.
  defp recheck_peer_owner({:ineligible, :peer_owns_ticket} = peer, issue, id, live, opts) do
    if ownership_on?(opts),
      do: Instance.eligible?(issue, id, live, Aiur.Ownership.owner(issue, opts)),
      else: peer
  end

  defp recheck_peer_owner(other, _issue, _id, _live, _opts), do: other

  # Under durable ownership the roster is advisory: the GitHub claim decides.
  defp roster_unreadable(opts), do: if(ownership_on?(opts), do: {:eligible, []}, else: {{:unavailable, :live_roster_unknown}, []})

  defp ownership_on?(opts), do: Keyword.get_lazy(opts, :ownership_enabled, &Aiur.Ownership.enabled?/0)

  defp acquire_lease(issue, opts) do
    DispatchClaim.acquire(issue,
      claim_fun: Keyword.get(opts, :lease_claim_fun, &LeaseStore.claim/1),
      degrade_on_store_error: ownership_on?(opts)
    )
  end

  defp discard_admission(state, issue, opts, owned, lease) do
    if Map.has_key?(state.running, issue.id) or TrackerTasks.running?(state, {:rework_claim, issue.id}) do
      state
    else
      if match?({:ok, _}, owned), do: Fence.unregister(issue.identifier)
      discard_lease(state, issue, opts, lease)
    end
  end

  defp discard_lease(state, issue, opts, {:ok, :acquired}) do
    release = Keyword.get(opts, :lease_release_fun, &LeaseStore.release/1)

    if async_admission?(state, opts) do
      TrackerTasks.start(state, {:dispatch_ownership, issue.id}, fn -> release.(issue) end, fn current, _ -> current end)
    else
      _ = release.(issue)
      state
    end
  end

  defp discard_lease(state, _issue, _opts, _lease), do: state

  # A hold at the usage floor is not an exhausted provider, and the operator
  # who set the floor needs the difference in the alert text (#7504).
  defp all_limited_reason(candidates) do
    case UsageFloorGate.hold_reason(candidates) do
      nil ->
        "No provider route is currently available. #{ModelAvailability.provider_freshness_detail(candidates)}"

      floor_reason ->
        "Dispatch held: #{floor_reason}. It clears when a rate window resets; no running agent is affected."
    end
  end

  defp prepare_for_dispatch(state, issue, opts) do
    with false <- Handoff.dispatch_held?(),
         {:ok, prepared} <- OptimisticDispatch.prepare_for_dispatch(issue, opts),
         :ok <- HostedModeCheck.validate_configured_dispatch(prepared, opts),
         {:ok, selected_issue} <-
           Toolchain.select_for_dispatch(force_backend(prepared, Keyword.get(opts, :forced_backend))),
         # Check and hold in one call, before the next claim reads the reserve (#7890).
         :ok <- CapacityGate.claim(selected_issue, opts) do
      state = %{
        state
        | model_fallback_waiting: MapSet.delete(state.model_fallback_waiting, selected_issue.id)
      }

      {:ready, state, selected_issue}
    else
      true ->
        {:hold, Candidates.emit_dispatch_attempt_decline(state, issue, :handoff_hold, false)}

      {:hold, reason} ->
        {:declined, Candidates.emit_dispatch_attempt_decline(state, issue, {:capacity_held, reason}, false)}

      {:error, reason} ->
        {:declined, Candidates.emit_dispatch_attempt_decline(state, issue, reason, false)}

      {:all_limited, candidates} ->
        if MapSet.member?(state.model_fallback_waiting, issue.id) do
          {:hold, Candidates.emit_dispatch_attempt_decline(state, issue, :model_fallback_waiting, false)}
        else
          Signal.alert("ticket.#{issue.identifier}.agent.model_fallback_waiting",
            issue: issue.identifier,
            reason: all_limited_reason(candidates),
            needs_attention: true,
            severity: "warning"
          )

          state = %{state | model_fallback_waiting: MapSet.put(state.model_fallback_waiting, issue.id)}
          {:hold, Candidates.emit_dispatch_attempt_decline(state, issue, :model_fallback_waiting, false)}
        end
    end
  end

  # A workflow stage route applies only when no backend is forced, so a forced backend never meets its label.
  defp force_backend(issue, nil), do: StageRoute.pin(issue)

  defp force_backend(issue, backend) when is_binary(backend) do
    labels =
      Enum.reject(issue.labels, fn label ->
        spec = label |> to_string() |> String.downcase() |> String.replace_prefix("model:", "")

        spec in CodingAgent.known_backends() or
          Enum.any?(CodingAgent.known_backends(), &String.starts_with?(spec, &1 <> "-"))
      end)

    %{issue | labels: labels ++ ["model:#{backend}"]}
  end

  # #8831: a ticket re-dispatched with no new commit and no new Command is held, not launched.
  defp dispatch_unless_empty(state, issue, attempt, worker_host, opts, dispatch_to_worker) do
    case EmptyDispatch.record(state, issue, System.monotonic_time(:millisecond), Keyword.take(opts, [:evidence])) do
      {:ok, state} -> dispatch_to_worker.(state, issue, attempt, worker_host, opts)
      {:trip, state, count} -> EmptyDispatch.trip(state, issue, count)
    end
  end

  defp dispatch_after_workspace_wait_or_thrash_check(
         state,
         issue,
         attempt,
         worker_host,
         opts,
         dispatch_to_worker
       ) do
    workspace_ownership = state.dispatch_recovery.workspace_ownership

    case Map.pop(workspace_ownership.ready, issue.id) do
      {nil, _ready} ->
        case Budgets.check_thrash_budget(state, issue.id, System.monotonic_time(:millisecond)) do
          {:trip, tripped_state} ->
            BudgetTrip.trip_thrash_breaker(tripped_state, issue)

          {:ok, budgeted_state} ->
            dispatch_unless_empty(budgeted_state, issue, attempt, worker_host, opts, dispatch_to_worker)
        end

      {envelope, ready} ->
        workspace_ownership = %{workspace_ownership | ready: ready}
        state = put_in(state.dispatch_recovery.workspace_ownership, workspace_ownership)
        envelope_attempt = Map.get(envelope, :retry_attempt, attempt) || attempt
        envelope_host = Map.get(envelope, :worker_host, worker_host) || worker_host

        envelope_opts =
          Keyword.put(
            opts,
            :prior_work,
            Map.get(envelope, :prior_work, Keyword.get(opts, :prior_work, false))
          )
          |> Keyword.put(
            :forced_backend,
            Map.get(envelope, :forced_backend, Keyword.get(opts, :forced_backend))
          )
          |> Keyword.put(
            :stalled_alert_outstanding,
            Map.get(
              envelope,
              :stalled_alert_outstanding,
              Keyword.get(opts, :stalled_alert_outstanding, false)
            )
          )
          |> Keyword.put(
            :workspace_path,
            Map.get(envelope, :workspace_path, Keyword.get(opts, :workspace_path))
          )
          |> Keyword.put(
            :redispatch_safety,
            Map.get(envelope, :redispatch_safety, Keyword.get(opts, :redispatch_safety))
          )

        dispatch_to_worker.(state, issue, envelope_attempt, envelope_host, envelope_opts)
    end
  end
end
