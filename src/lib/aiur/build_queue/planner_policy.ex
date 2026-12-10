defmodule Aiur.BuildQueue.PlannerPolicy do
  @moduledoc false
  alias Aiur.BuildQueue.Model.{Item, Observation}

  @spec decide(Item.t(), Observation.t() | nil, term(), map()) :: {atom(), term(), list()}
  def decide(item, observation, verdict, context) do
    labels = if observation, do: observation.labels, else: []
    prefix = Keyword.fetch!(context.opts, :label_prefix)
    todo = "#{prefix}:todo" in labels
    claim = if is_map(context.input.claims), do: Map.get(context.input.claims, item.issue_id, :unavailable), else: :unavailable
    facts = %{item: item, observation: observation, verdict: verdict, context: context, labels: labels, prefix: prefix, todo: todo, claim: claim}
    derive(facts)
  end

  defp derive(f) do
    cond do
      is_nil(f.observation) ->
        result(:unknown, :observation_unavailable)

      completed?(f) ->
        completed(f)

      source_or_pending?(f) ->
        source_or_pending(f)

      # A failed closure read has no labels; it must not read as a removed queue marker.
      f.observation.open? == :unknown ->
        result(:unknown, :observation_unavailable)

      "#{f.prefix}:queued" not in f.labels or f.observation.open? == false ->
        closed_or_removed(f)

      claimed?(f) ->
        claimed(f)

      true ->
        managed(f)
    end
  end

  defp completed?(%{observation: %Observation{open?: false, state_reason: "completed"}}), do: true
  defp completed?(_), do: false

  defp completed(f) do
    if unmarked?(f), do: result(:completed, nil), else: result(:completed, nil, {:unmark, f.item.issue_id})
  end

  defp source_verdict?(f), do: Map.has_key?(Keyword.get(f.context.opts, :source_verdicts, %{}), f.item.issue_id)

  defp source_or_pending(f) do
    cond do
      source_verdict?(f) -> result(:unknown, elem(f.verdict, 1))
      write_in_flight?(f) -> result(:unknown, :write_in_flight)
      true -> result(:unknown, :marker_pending)
    end
  end

  defp source_or_pending?(f), do: source_verdict?(f) or write_in_flight?(f) or awaiting_marker?(f)

  # A promotion or withdrawal still running makes this observation unreadable for the item.
  defp write_in_flight?(f), do: f.item.issue_id == Keyword.get(f.context.opts, :write_in_flight)

  defp closed_or_removed(f) do
    if "#{f.prefix}:queued" in f.labels, do: closed(f.observation), else: unmarked_member(f)
  end

  # A missing marker reads as an operator removal only from two observations, both taken after the last successful mark.
  defp unmarked_member(f) do
    first_miss = f.context.opts |> Keyword.get(:marker_misses, %{}) |> Map.get(f.item.issue_id)

    cond do
      f.observation.observed_at_ms <= marked_at(f) -> result(:unknown, :marker_pending)
      is_integer(first_miss) and f.observation.observed_at_ms > first_miss -> result(:removed, nil, {:dequeue, f.item.issue_id})
      true -> result(:unknown, :marker_missing)
    end
  end

  defp marked_at(f) do
    f.context.input.intents
    |> Enum.filter(&(&1.issue_id == f.item.issue_id and &1.action == :mark and &1.outcome == :ok))
    |> Enum.map(&(&1.completed_at_ms || &1.recorded_at_ms))
    |> Enum.max(fn -> -1 end)
  end

  defp unmarked?(f) do
    case Enum.find(Enum.reverse(f.context.input.intents), &(&1.issue_id == f.item.issue_id and &1.action in [:mark, :unmark])) do
      %{action: :unmark, outcome: :ok} -> true
      _ -> false
    end
  end

  defp awaiting_marker?(f) do
    marker = Enum.find(Enum.reverse(f.context.input.intents), &(&1.issue_id == f.item.issue_id and &1.action in [:mark, :unmark]))
    "#{f.prefix}:queued" not in f.labels and marker != nil and marker.action == :mark and marker.outcome != :ok
  end

  defp managed(%{item: %{override: override}} = f) when not is_nil(override) do
    if parked?(f) or not f.todo, do: result(:held, :parked_marker), else: result(:overridden, override)
  end

  defp managed(f) do
    cond do
      f.todo and not own_promotion?(f) -> manual_promotion(f)
      awaiting_promotion?(f) -> result(:unknown, :awaiting_promotion_observation)
      external_removal?(f) -> external_hold(f)
      restored_todo?(f) -> clear_external_hold(f)
      held?(f) -> result(:held, f.item.hold || :queue_hold)
      true -> managed_labels(f)
    end
  end

  # `todo` is back on a queue-promoted ticket an external removal held: the removal
  # was reversed, so the sticky hold no longer describes the ticket.
  defp restored_todo?(f), do: f.todo and f.item.hold == :external

  defp clear_external_hold(f) do
    {state, reason, actions} = managed(%{f | item: %{f.item | hold: nil}})
    {state, reason, [{:clear_external_hold, f.item.issue_id} | actions]}
  end

  defp manual_promotion(f) do
    cond do
      adoption_withdrawal?(f) -> withdrawal(f)
      unobserved_withdrawal?(f) -> result(:unknown, :awaiting_withdrawal_observation)
      true -> result(:overridden, :manual_promotion, {:mark_override, f.item.issue_id})
    end
  end

  # The queue's own todo withdrawal postdates this observation, so its todo label is stale evidence.
  defp unobserved_withdrawal?(f) do
    Enum.any?(f.context.input.intents, fn intent ->
      intent.issue_id == f.item.issue_id and intent.action == :withdraw and intent.outcome in [nil, :ok] and
        "#{f.prefix}:todo" not in intent.target_labels and (intent.completed_at_ms || intent.recorded_at_ms) > f.observation.observed_at_ms
    end)
  end

  defp adoption_withdrawal?(f) do
    f.todo and f.item.override == nil and not own_promotion?(f) and f.verdict != :ready and
      (Map.fetch!(f.context.queues, f.item.queue_id).kind in [:build_order, :feature, :epic] or prequeued_todo?(f))
  end

  defp prequeued_todo?(f) do
    prequeued_mark?(f) and not withdrawn_todo?(f)
  end

  defp prequeued_mark?(f) do
    Enum.any?(f.context.input.intents, fn intent ->
      intent.issue_id == f.item.issue_id and intent.action == :mark and intent.outcome in [nil, :ok] and
        "#{f.prefix}:queued" in intent.target_labels and intent.preexisting_todo? and intent.recorded_at_ms <= f.observation.observed_at_ms
    end)
  end

  defp withdrawn_todo?(f) do
    Enum.any?(f.context.input.intents, fn intent ->
      intent.issue_id == f.item.issue_id and intent.action == :withdraw and intent.outcome == :ok and
        "#{f.prefix}:todo" not in intent.target_labels and intent.recorded_at_ms <= f.observation.observed_at_ms
    end)
  end

  defp managed_labels(f) do
    cond do
      f.todo and own_promotion?(f) -> promoted(f)
      withdrawing?(f) and intent?(f, :withdraw) -> released(f)
      true -> ready_or_waiting(f)
    end
  end

  defp released(f) do
    {state, reason, _actions} = ready_or_waiting(f)
    result(state, reason, {:hold_release, f.item.issue_id})
  end

  defp closed(%Observation{state_reason: "completed"}), do: result(:completed, nil)
  defp closed(%Observation{state_reason: "not_planned"}), do: result(:cancelled, nil)
  defp closed(_observation), do: result(:unknown, :closed_reason)

  defp claimed?(f) do
    markers = ~w(queued paused parked)
    Enum.any?(f.labels, &(String.starts_with?(&1, "#{f.prefix}:") and &1 != "#{f.prefix}:todo" and String.replace_prefix(&1, "#{f.prefix}:", "") not in markers)) or f.claim == :claimed
  end

  defp claimed(f) do
    if withdrawing?(f), do: result(:claimed, nil, {:hold_release, f.item.issue_id}), else: result(:claimed, nil)
  end

  defp awaiting_promotion?(%{todo: false, item: %{promoted_at: %DateTime{} = promoted_at}, observation: observation}),
    do: observation.observed_at_ms <= DateTime.to_unix(promoted_at, :millisecond)

  defp awaiting_promotion?(_facts), do: false

  # A pause or parking marker is an operator hold the labels already carry, not a removal.
  defp external_removal?(f), do: not f.todo and f.item.promoted_at != nil and not parked?(f) and not intent?(f, :withdraw)
  defp own_promotion?(f), do: f.item.promoted_at != nil or intent?(f, :promote)

  defp intent?(f, action) do
    Enum.any?(f.context.input.intents, fn intent ->
      intent.issue_id == f.item.issue_id and intent.action == action and intent.outcome in [nil, :ok] and
        intent.recorded_at_ms <= f.observation.observed_at_ms and MapSet.new(intent.target_labels) == MapSet.new(f.labels)
    end)
  end

  defp external_hold(%{item: %{hold: :external}}), do: result(:held, :external)
  defp external_hold(f), do: result(:held, :external, {:mark_external_hold, f.item.issue_id})

  defp held?(f), do: f.item.hold != nil or Map.fetch!(f.context.queues, f.item.queue_id).held
  defp withdrawing?(f), do: MapSet.member?(Keyword.get(f.context.opts, :withdrawal_holds, MapSet.new()), f.item.issue_id)

  defp promoted(%{claim: {:declined, {:queue_set_order, reason}}} = f), do: set_wait(f, reason)

  defp promoted(%{claim: {:declined, :unauthorized}}), do: result(:promoted_unauthorized, :unauthorized)

  defp promoted(%{claim: :authorization_pending}), do: result(:held, :authorization_pending)

  defp promoted(f), do: promoted_ready_or_withdraw(f)

  defp set_wait(f, reason) do
    {state, existing_reason, actions} = promoted_ready_or_withdraw(f)
    {state, existing_reason || reason, actions}
  end

  defp promoted_ready_or_withdraw(f) do
    cond do
      unavailable_unauthorized?(f) -> result(:promoted_unauthorized, :unauthorized)
      f.verdict == :ready and not held?(f) -> promoted_ready(f)
      true -> withdrawal(f)
    end
  end

  defp withdrawal(f) do
    cond do
      not withdrawing?(f) -> result(:promoted, :withdrawal_pending, {:begin_withdraw, f.item.issue_id})
      f.claim == :unavailable -> result(:held, :claim_check_unavailable)
      f.claim == :unclaimed and fresh?(f) and not match?({:unknown, _}, f.verdict) -> result(:promoted, :withdrawal_pending, {:withdraw, f.item.issue_id})
      true -> result(:promoted, :withdrawal_pending)
    end
  end

  defp unavailable_unauthorized?(f), do: f.claim == :unavailable and Enum.any?(f.context.input.latches, &(&1.key == {:promoted_unauthorized, f.item.issue_id}))

  defp promoted_ready(f) do
    if withdrawing?(f), do: result(:promoted, nil, {:hold_release, f.item.issue_id}), else: result(:promoted, nil)
  end

  defp ready_or_waiting(%{verdict: {:unknown, reasons}}), do: result(:unknown, reasons)
  defp ready_or_waiting(%{verdict: {:failed, reasons}}), do: result(:failed_prerequisite, reasons)
  defp ready_or_waiting(%{verdict: :waiting}), do: result(:waiting, nil)

  defp ready_or_waiting(f) do
    cond do
      parked?(f) and not Keyword.get(f.context.opts, :promote_parked?, false) -> result(:held, :parked_marker)
      not fresh?(f) -> result(:unknown, :stale)
      true -> result(:ready, nil, {:promote, f.item.issue_id})
    end
  end

  defp parked?(f), do: Enum.any?(f.labels, &(&1 in ["#{f.prefix}:paused", "#{f.prefix}:parked", "needs-triage", "human:todo"] or String.starts_with?(&1, "epic:")))
  defp fresh?(f), do: f.observation.observed_at_ms <= f.context.input.now_ms and f.context.input.now_ms - f.observation.observed_at_ms <= Keyword.fetch!(f.context.opts, :observation_max_age_ms)
  defp result(state, reason), do: {state, reason, []}
  defp result(state, reason, action), do: {state, reason, [action]}
end
