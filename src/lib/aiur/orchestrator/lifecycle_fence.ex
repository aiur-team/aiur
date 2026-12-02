defmodule Aiur.Orchestrator.LifecycleFence do
  @moduledoc """
  Orchestrator-owned fence for authoritative input that has not reached the
  provider yet.

  The fence lives on the running entry and is keyed by concrete queue item IDs,
  so queue claim cannot be mistaken for provider delivery and duplicate event
  routing cannot create an anonymous epoch.
  """

  require Logger
  alias Aiur.AgentQueueItem
  alias Aiur.Config
  alias Aiur.Issue
  alias Aiur.Orchestrator.{DispatchPolicy, Reconciler, ReviewFreshness, State, TicketTransition, TrackerTasks}
  alias Aiur.Orchestrator.OperatorMessages.DeliveryPolicy

  @pr_anchored_state "pr-watch"

  @type t :: %{
          generation: pos_integer(),
          authoritative_state: String.t() | nil,
          pending_item_ids: MapSet.t(integer()),
          opened_at: DateTime.t()
        }

  @spec protect_queued_item(State.t(), String.t(), AgentQueueItem.t()) :: State.t()
  def protect_queued_item(%State{} = state, identifier, %AgentQueueItem{} = item)
      when is_binary(identifier) do
    case {State.find_running_key_by_identifier(state.running, identifier), authoritative_item?(item)} do
      {nil, _authoritative?} ->
        state

      {_issue_id, false} ->
        state

      {issue_id, true} ->
        protect_running_entry(state, issue_id, item)
    end
  end

  # `aiur rework` (Open-Games #327): the Executor's rework must outrank a worker
  # turn still in flight. Pinning the cached state before the reason is queued
  # makes that reason's fence hold `rework`, so a stale review handoff is
  # restored and CI cannot move the ticket until the worker has the reason.
  @spec pin_rework(State.t(), String.t()) :: State.t()
  def pin_rework(%State{} = state, identifier) when is_binary(identifier) do
    case State.find_running_key_by_identifier(state.running, identifier) do
      nil ->
        state

      issue_id ->
        update_in(state.running[issue_id], &pin_entry_rework/1)
    end
  end

  defp pin_entry_rework(entry), do: entry |> Map.update(:issue, nil, &pin_issue_rework/1) |> pin_fence_rework(fence_for_entry(entry))

  defp pin_issue_rework(%Issue{} = issue), do: %{issue | state: "rework"}
  defp pin_issue_rework(other), do: other

  defp pin_fence_rework(entry, nil), do: entry
  defp pin_fence_rework(entry, fence), do: Map.put(entry, :lifecycle_fence, %{fence | authoritative_state: "rework", generation: fence.generation + 1})

  @spec acknowledge_provider_delivery(State.t(), AgentQueueItem.t()) :: State.t()
  def acknowledge_provider_delivery(%State{} = state, %AgentQueueItem{} = item) do
    case State.find_running_key_by_identifier(state.running, item.target_issue_identifier) do
      nil ->
        state

      issue_id ->
        update_fence(state, issue_id, &remove_pending_item(&1, item.id))
    end
  end

  @spec protected_item?(State.t(), AgentQueueItem.t() | integer()) :: boolean()
  def protected_item?(%State{} = state, %AgentQueueItem{id: item_id}),
    do: protected_item?(state, item_id)

  def protected_item?(%State{} = state, item_id) when is_integer(item_id) do
    Enum.any?(state.running, fn
      {_issue_id, %{lifecycle_fence: %{pending_item_ids: pending_item_ids}}} ->
        MapSet.member?(pending_item_ids, item_id)

      _entry ->
        false
    end)
  end

  @spec reconcile_observed_state(State.t(), Issue.t()) :: :admit | {:fenced, State.t()}
  def reconcile_observed_state(%State{} = state, %Issue{} = issue) do
    reconcile_observed_state(state, issue, DispatchPolicy.terminal_state_set())
  end

  @doc false
  @spec reconcile_observed_state(State.t(), Issue.t(), MapSet.t()) :: :admit | {:fenced, State.t()}
  def reconcile_observed_state(%State{} = state, %Issue{} = issue, terminal_states) do
    case running_fence(state, issue) do
      # A fence protects a lifecycle write that a live agent still has in
      # flight, and it closes when that agent's provider acknowledges the
      # queued item. A DEACTIVATED entry has no provider left to acknowledge
      # anything: the agent finished, handed the ticket to human review, and
      # the entry is kept only so a later rework can reuse it. Fencing that
      # entry latched it permanently — `reconcile_observed_state` returned
      # `{:fenced, _}` on every poll, so `maybe_reactivate_or_refresh/2` never
      # ran, the deactivated entry stayed in `state.running`, and from then on
      # `dispatch_state_decision/4` skipped the ticket as `:already_running`
      # (silently) while the entry went on holding a fleet slot. That is how a
      # ticket relabelled `agent:rework` after a review sat for an hour with
      # free capacity, absent from the board, with its agent long gone.
      #
      # Admit instead, and the ordinary path reactivates the deactivated entry
      # and redispatches. Live, paused and completed entries are unchanged:
      # they still have a provider (or their own replacement path).
      {issue_id, _fence} when is_binary(issue_id) ->
        if admit_parked_worker?(Map.get(state.running, issue_id), issue) do
          :admit
        else
          reconcile_fenced_observation(state, issue, terminal_states)
        end

      _none ->
        :admit
    end
  end

  defp admit_parked_worker?(%{control: %{status: :paused}, paused_reason: :ci_wait}, %Issue{state: state}),
    do: normalize_state(state) == "rework"

  defp admit_parked_worker?(entry, _issue), do: State.deactivated_running_entry?(entry)

  defp reconcile_fenced_observation(%State{} = state, %Issue{} = issue, terminal_states) do
    case running_fence(state, issue) do
      {issue_id, %{authoritative_state: nil}} ->
        adopt_first_observation(state, issue_id, issue)

      {issue_id, fence = %{authoritative_state: authoritative_state}}
      when is_binary(authoritative_state) ->
        actual_state = normalize_state(issue.state)

        cond do
          DispatchPolicy.terminal_issue_state?(actual_state, terminal_states) ->
            reconcile_terminal_observation(
              state,
              issue,
              fence,
              actual_state,
              authoritative_state
            )

          actual_state == authoritative_state ->
            {:fenced, state}

          actual_state == "rework" ->
            {:fenced, adopt_observed_state(state, issue_id, issue, actual_state)}

          true ->
            {:fenced,
             restore_authoritative_state(
               state,
               issue,
               actual_state,
               authoritative_state
             )}
        end

      _none ->
        :admit
    end
  end

  # Same rule as `reconcile_observed_state/3` above, applied to the CI
  # lifecycle's handoffs: a fence on a DEACTIVATED entry has no provider left
  # to acknowledge its pending item, so it can never close.
  #
  # `ci-wait` is the state where that latch is fatal. It is in
  # `DispatchPolicy.@no_agent_work_states`, so neither the dispatch poll nor
  # `aiur resume` can ever select the ticket (both answer
  # `:no_agent_work_state`). Its only two exits are `transition_ci_pass/3` on a
  # green CI poll and `transition_ci_wait_fallback/2` on the `ci_wait_rewake`
  # timer — and both are gated on this predicate and merely log when they
  # refuse. So a trusted comment landing in the seconds after an agent parked
  # its ticket in `ci-wait` and exited stranded that ticket permanently: CI went
  # green, nothing moved, no alert fired, and the ticket was absent from the
  # status board. Only the terminal-observation path has a grace window
  # (`terminal_fence_expired?/1`); a non-terminal park has none (#2800).
  #
  # Admitting the handoff is also what the fence wanted: the item stays queued
  # and the dispatcher carries the fence forward, so the redispatched agent is
  # handed it before it does any work.
  @spec handoff_blocked?(State.t(), Issue.t()) :: boolean()
  def handoff_blocked?(%State{} = state, %Issue{} = issue) do
    case running_fence(state, issue) do
      {issue_id, _fence} ->
        not State.deactivated_running_entry?(Map.get(state.running, issue_id))

      _none ->
        false
    end
  end

  @spec fence_for_entry(map()) :: map() | nil
  def fence_for_entry(%{lifecycle_fence: %{pending_item_ids: %MapSet{} = pending_item_ids} = fence}) do
    if MapSet.size(pending_item_ids) > 0, do: fence, else: nil
  end

  def fence_for_entry(_entry), do: nil

  defp protect_running_entry(state, issue_id, item) do
    entry = Map.fetch!(state.running, issue_id)
    existing_fence = fence_for_entry(entry)
    comment_rework? = trusted_comment_item?(item) and not pr_anchored_entry?(entry)

    fence = %{
      generation: next_generation(existing_fence),
      authoritative_state: derive_authoritative_state(existing_fence, entry, comment_rework?),
      pending_item_ids: put_pending_item(existing_fence, item.id),
      opened_at: if(existing_fence, do: existing_fence.opened_at, else: DateTime.utc_now())
    }

    updated_entry =
      entry
      |> maybe_refresh_comment_rework(comment_rework?)
      |> Map.put(:lifecycle_fence, fence)

    %{state | running: Map.put(state.running, issue_id, updated_entry)}
  end

  defp derive_authoritative_state(existing_fence, entry, comment_rework?) do
    cond do
      comment_rework? -> "rework"
      is_map(existing_fence) -> existing_fence.authoritative_state
      State.completed_provenance?(entry) -> nil
      true -> normalize_state(get_in(entry, [:issue, Access.key(:state)])) || "in-progress"
    end
  end

  defp next_generation(%{generation: generation}) when is_integer(generation), do: generation + 1
  defp next_generation(_existing_fence), do: 1

  defp put_pending_item(%{pending_item_ids: %MapSet{} = pending_item_ids}, item_id),
    do: MapSet.put(pending_item_ids, item_id)

  defp put_pending_item(_existing_fence, item_id), do: MapSet.new([item_id])

  @spec remove_pending_item(t(), integer()) :: t() | nil
  defp remove_pending_item(fence, item_id) do
    remaining = MapSet.delete(fence.pending_item_ids, item_id)

    if MapSet.size(remaining) == 0, do: nil, else: %{fence | pending_item_ids: remaining}
  end

  defp authoritative_item?(%AgentQueueItem{category: :operator_message}), do: true
  defp authoritative_item?(%AgentQueueItem{} = item), do: trusted_comment_item?(item)

  defp trusted_comment_item?(%AgentQueueItem{
         category: :coordination_event,
         event_type: :events_digest,
         body: %{events: events}
       })
       when is_list(events),
       do:
         DeliveryPolicy.trusted_comment_event_digest?(events) and
           Enum.any?(events, &comment_event_warrants_rework?/1)

  defp trusted_comment_item?(_item), do: false

  # A trusted comment digest is a *rework* intent only when it is a live
  # judgement against the current head. An `APPROVED` pull request, or a review
  # that predates the head commit, is not rework (#1756): the comment wake
  # already refuses to route on it, so the fence must not either — otherwise a
  # pending digest arms the fence with an authoritative `rework` state that
  # restores a `human-review` ticket back to rework while `reviewDecision` is
  # `APPROVED`, re-feeding the no-op dispatch loop (#1754).
  defp comment_event_warrants_rework?(event) when is_map(event) do
    ReviewFreshness.rework_skip_reason(event) == nil
  end

  defp comment_event_warrants_rework?(_event), do: true

  defp pr_anchored_entry?(%{issue: %Issue{state: state}}),
    do: normalize_state(state) == @pr_anchored_state

  defp pr_anchored_entry?(_entry), do: false

  defp maybe_refresh_comment_rework(%{issue: %Issue{} = issue} = entry, true),
    do: %{entry | issue: %{issue | state: "rework"}}

  defp maybe_refresh_comment_rework(entry, _comment_rework?), do: entry

  defp running_fence(state, issue) do
    issue_id =
      cond do
        is_binary(issue.id) and Map.has_key?(state.running, issue.id) -> issue.id
        is_binary(issue.identifier) -> State.find_running_key_by_identifier(state.running, issue.identifier)
        true -> nil
      end

    case Map.get(state.running, issue_id) do
      nil -> nil
      entry -> if fence = fence_for_entry(entry), do: {issue_id, fence}
    end
  end

  defp restore_authoritative_state(state, issue, actual_state, authoritative_state)
       when is_binary(actual_state) do
    restore_nonterminal_authoritative_state(
      state,
      issue,
      actual_state,
      authoritative_state
    )
  end

  defp restore_authoritative_state(state, issue, actual_state, authoritative_state) do
    Logger.warning(
      "Lifecycle handoff rejected while authoritative input is undelivered: " <>
        "#{State.issue_context(issue)} observed_state=#{inspect(actual_state)} " <>
        "authoritative_state=#{authoritative_state} decision=keep_runner"
    )

    state
  end

  # Tracker observations do not extend the oldest pending delivery's deadline.
  defp adopt_first_observation(state, issue_id, issue) do
    case normalize_state(issue.state) do
      observed_state when is_binary(observed_state) ->
        {:fenced,
         adopt_observed_state(
           state,
           issue_id,
           issue,
           observed_state
         )}

      _ ->
        {:fenced, state}
    end
  end

  defp adopt_observed_state(state, issue_id, issue, observed_state) do
    entry = Map.fetch!(state.running, issue_id)
    fence = Map.fetch!(entry, :lifecycle_fence)

    updated_fence = %{
      fence
      | authoritative_state: observed_state,
        generation: fence.generation + 1,
        opened_at: fence.opened_at
    }

    cached_issue =
      case Map.get(entry, :issue) do
        %Issue{} = existing -> %{existing | state: observed_state}
        _other -> %{issue | state: observed_state}
      end

    updated_entry =
      entry
      |> Map.put(:issue, cached_issue)
      |> Map.put(:lifecycle_fence, updated_fence)

    Logger.info(
      "Lifecycle fence adopted observed tracker state: " <>
        "#{State.issue_context(issue)} generation=#{updated_fence.generation}"
    )

    %{state | running: Map.put(state.running, issue_id, updated_entry)}
  end

  defp restore_nonterminal_authoritative_state(
         state,
         issue,
         actual_state,
         authoritative_state
       ) do
    issue_key = to_string(issue.id || issue.identifier)
    input = Reconciler.issue_input(state, issue.id)

    TrackerTasks.run(
      state,
      {:lifecycle_restore, issue.id},
      fn ->
        TicketTransition.write_state(issue_key, authoritative_state, writer: :lifecycle_fence, expected_state: actual_state)
      end,
      fn current, result ->
        if Reconciler.issue_input(current, issue.id) == input do
          apply_authoritative_restore(current, issue, actual_state, authoritative_state, result)
        else
          current
        end
      end
    )
  end

  defp apply_authoritative_restore(state, issue, actual_state, authoritative_state, result) do
    case result do
      :ok ->
        Logger.info(
          "Stale lifecycle handoff restored while authoritative input is undelivered: " <>
            "#{State.issue_context(issue)} observed_state=#{actual_state} " <>
            "authoritative_state=#{authoritative_state}"
        )

        refresh_cached_authoritative_state(state, issue, authoritative_state)

      {:error, reason} ->
        Logger.warning(
          "Lifecycle handoff restore deferred while authoritative input is undelivered: " <>
            "#{State.issue_context(issue)} observed_state=#{actual_state} " <>
            "authoritative_state=#{authoritative_state} reason=#{inspect(reason)}"
        )

        state
    end
  end

  defp refresh_cached_authoritative_state(state, issue, authoritative_state) do
    case running_fence(state, issue) do
      {issue_id, _fence} ->
        update_in(state.running[issue_id].issue, fn
          %Issue{} = cached_issue -> %{cached_issue | state: authoritative_state}
          other -> other
        end)

      nil ->
        state
    end
  end

  defp update_fence(state, issue_id, update) do
    case Map.get(state.running, issue_id) do
      %{lifecycle_fence: fence} = entry ->
        updated_entry =
          case update.(fence) do
            nil -> Map.delete(entry, :lifecycle_fence)
            updated_fence -> Map.put(entry, :lifecycle_fence, updated_fence)
          end

        %{state | running: Map.put(state.running, issue_id, updated_entry)}

      _entry ->
        state
    end
  end

  defp normalize_state(state) when is_binary(state), do: DispatchPolicy.normalize_issue_state(state)
  defp normalize_state(_state), do: nil

  defp reconcile_terminal_observation(
         state,
         issue,
         fence,
         actual_state,
         authoritative_state
       ) do
    if terminal_fence_expired?(fence) do
      Logger.info(
        "Terminal tracker state observed after lifecycle fence grace; admitting for teardown: " <>
          "#{State.issue_context(issue)} observed_state=#{actual_state} authoritative_state=#{authoritative_state}"
      )

      :admit
    else
      Logger.info(
        "Terminal tracker state observed while lifecycle fence grace is active; keeping runner: " <>
          "#{State.issue_context(issue)} observed_state=#{actual_state} authoritative_state=#{authoritative_state}"
      )

      {:fenced, state}
    end
  end

  defp terminal_fence_expired?(%{opened_at: %DateTime{} = opened_at}) do
    DateTime.diff(DateTime.utc_now(), opened_at, :second) >=
      Config.terminal_fence_grace_seconds()
  end

  defp terminal_fence_expired?(_fence), do: false
end
