defmodule Aiur.DecisionStore.Revisions do
  @moduledoc false

  alias Aiur.Commands.Answering
  alias Aiur.Commands.ConflictSummary
  alias Aiur.Commands.Overrides, as: CommandOverrides
  alias Aiur.Decision
  alias Aiur.DecisionAnswer
  alias Aiur.DecisionRevision
  alias Aiur.DecisionStore.AgentLifecycle
  alias Aiur.DecisionStore.Answers
  alias Aiur.DecisionStore.AppendRecovery
  alias Aiur.DecisionStore.Dispatch
  alias Aiur.DecisionStore.FailureAttention
  alias Aiur.DecisionStore.Overrides
  alias Aiur.DecisionStore.Persistence
  alias Aiur.DecisionStore.Settlement
  alias Aiur.DecisionStore.Withdrawals
  alias Aiur.SecretRedactor

  @spec handle_revision(term(), term(), term(), term()) :: term()
  def handle_revision(decision_id, payload, opts, state) do
    with {:ok, decision} <- Answers.fetch_decision(state, decision_id),
         %DecisionAnswer{} <- Decision.active_answer(decision),
         {:ok, actor} <- Answers.fetch_actor(opts),
         :ok <- Answers.validate_requester_actor(actor, decision),
         :ok <- require_new_actor_may_replace(decision, payload, actor),
         :ok <- Answers.require_relay_enabled(actor, state),
         :ok <- require_relay_may_replace(decision, actor) do
      case find_revision_replay(decision, payload) do
        %DecisionRevision{} = accepted -> replay_revision(decision, accepted, payload, actor, opts, state)
        nil -> accept_revision_unless_moot(decision, payload, actor, opts, state)
      end
    else
      nil -> {:reply, {:error, :answer_missing}, state}
      {:error, reason} -> {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
    end
  end

  @spec handle_override(String.t(), map(), keyword(), map()) :: term()
  def handle_override(id, payload, opts, state) do
    with {:ok, decision} <- Answers.fetch_decision(state, id),
         %DecisionAnswer{} <- Decision.active_answer(decision),
         {:ok, actor} <- Answers.fetch_actor(opts) do
      case find_revision_replay(decision, payload) do
        %DecisionRevision{} = accepted ->
          correlated = correlate_override(payload, accepted.prior_action_id, accepted.sequence - 1)
          handle_revision(id, correlated, Keyword.put(opts, :override, accepted.override), state)

        nil ->
          accept_override(decision, payload, actor, opts, state)
      end
    else
      nil -> {:reply, {:error, :answer_missing}, state}
      {:error, reason} -> {:reply, {:error, reason}, state}
    end
  end

  defp accept_override(decision, payload, actor, opts, state) do
    target = CommandOverrides.target_ticket(decision).identifier

    if Keyword.get(opts, :override_target_identifier, target) == target,
      do: accept_target_override(decision, payload, actor, opts, state),
      else: {:reply, {:error, {:conflict, :override_target_changed}}, state}
  end

  defp accept_target_override(decision, payload, actor, opts, state) do
    opts = Keyword.put(opts, :override, Overrides.metadata(opts))
    correlated = correlate_override(payload, decision.active_action_id, decision.revision_sequence)
    replaceable? = ConflictSummary.for(decision, actor).replaceable

    current? =
      AgentLifecycle.payload_value(correlated, :expected_action_id) == decision.active_action_id and
        AgentLifecycle.payload_value(correlated, :expected_revision_sequence) == decision.revision_sequence

    if replaceable? and current?,
      do: handle_supersede(decision.decision_id, correlated, opts, state),
      else: handle_revision(decision.decision_id, correlated, opts, state)
  end

  defp correlate_override(payload, action_id, sequence) do
    payload
    |> Map.put_new("expected_action_id", AgentLifecycle.payload_value(payload, :expected_action_id) || action_id)
    |> Map.put_new("expected_revision_sequence", AgentLifecycle.payload_value(payload, :expected_revision_sequence) || sequence)
  end

  # A relayed quote must not override an answer recorded directly by the operator.
  # This runs in the serialized revision path, also used by supersede.
  defp require_relay_may_replace(decision, actor) do
    kind = Map.get(actor, :kind, Map.get(actor, "kind"))

    if kind in [:operator_relayed, "operator_relayed"] and
         match?(%DecisionAnswer{actor: %{kind: :operator}}, Decision.active_answer(decision)),
       do: {:error, {:answer_invalid, {:operator_relay, :operator_answer_present}}},
       else: :ok
  end

  # A mooted Command must never deliver again, so a new revision cannot revive
  # it: the revision transition would set it back to `:decided` (#2711).
  defp accept_revision_unless_moot(%Decision{decision_status: :moot}, _payload, _actor, _opts, state),
    do: {:reply, {:error, {:conflict, :moot}}, state}

  defp accept_revision_unless_moot(%Decision{kind: "workflow_gate"}, _payload, _actor, _opts, state),
    do: {:reply, {:error, {:conflict, :answer_delivered}}, state}

  defp accept_revision_unless_moot(decision, payload, actor, opts, state),
    do: accept_revision(decision, payload, actor, opts, state)

  # An exact replay returns its recorded revision and never replaces the active answer.
  defp require_new_actor_may_replace(decision, payload, actor) do
    case find_revision_replay(decision, payload) do
      nil -> Answering.require_actor_may_replace(actor, Decision.active_answer(decision))
      %DecisionRevision{} -> :ok
    end
  end

  # Supersede is the Executor's way to replace a decided answer that no agent
  # has received (#2711). It reuses the revision record, so the replaced answer
  # stays in the audit trail and only the newest action is dispatched. The
  # correlation comes from the current record inside this serialized call. An
  # exact retry keeps the correlation it was first recorded with, so it
  # replays as a duplicate even after the answer is delivered.
  @spec handle_supersede(term(), term(), term(), term()) :: term()
  def handle_supersede(decision_id, payload, opts, state) do
    with {:ok, decision} <- Answers.fetch_decision(state, decision_id),
         {:ok, actor} <- Answers.fetch_actor(opts) do
      case find_revision_replay(decision, payload) do
        %DecisionRevision{} = accepted ->
          correlated = supersede_payload(payload, accepted.prior_action_id, accepted.sequence - 1)
          handle_revision(decision_id, correlated, Keyword.put(opts, :actor, actor), state)

        nil ->
          supersede_current(decision, payload, Keyword.put(opts, :actor, actor), state)
      end
    else
      {:error, reason} -> {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
    end
  end

  defp supersede_current(decision, payload, opts, state) do
    case require_supersedable(decision) do
      :ok ->
        prior_action_id = decision.active_action_id
        correlated = supersede_payload(payload, prior_action_id, decision.revision_sequence)
        reply = handle_revision(decision.decision_id, correlated, opts, state)
        clear_superseded_delivery_attention(reply, decision, prior_action_id)

      {:error, reason} ->
        {:reply, {:error, Withdrawals.withdrawal_refused(state, decision, reason)}, state}
    end
  end

  defp require_supersedable(%Decision{decision_status: :decided} = decision), do: Withdrawals.require_withdrawable(decision)

  defp require_supersedable(%Decision{decision_status: status}) when status in [:open, :deferred],
    do: {:error, {:not_decided, status}}

  defp require_supersedable(%Decision{decision_status: status}) when status in [:acknowledged, :resolved],
    do: {:error, {:conflict, :answer_delivered}}

  defp require_supersedable(%Decision{decision_status: status}), do: {:error, {:conflict, status}}

  defp supersede_payload(payload, expected_action_id, expected_revision_sequence) do
    payload
    |> Map.drop([:expected_action_id, :expected_revision_sequence])
    |> Map.put("expected_action_id", expected_action_id)
    |> Map.put("expected_revision_sequence", expected_revision_sequence)
  end

  # A replaced answer may have raised a delivery-failure alert (the Khala #12
  # and #13 answers did). Nothing will retry that action again, so the alert is
  # cleared once the replacement is durable.
  defp clear_superseded_delivery_attention({:reply, {:ok, %{status: :accepted}}, _state} = reply, decision, action_id) do
    FailureAttention.emit_withdrawn_delivery_resolution(decision, action_id, :superseded)
    reply
  end

  defp clear_superseded_delivery_attention(reply, _decision, _action_id), do: reply

  defp find_revision_replay(decision, payload) do
    case AgentLifecycle.payload_value(payload, :idempotency_key) do
      token when is_binary(token) ->
        action_id =
          token
          |> String.trim()
          |> SecretRedactor.redact()
          |> then(&DecisionAnswer.action_id(decision.decision_id, &1))

        Enum.find(decision.revisions, &(&1.action_id == action_id))

      _other ->
        nil
    end
  end

  defp accept_revision(decision, payload, actor, opts, state) do
    active_answer = Decision.active_answer(decision)

    case normalize_revision(
           decision,
           payload,
           actor,
           opts,
           state,
           active_answer.action_id,
           decision.revision_sequence
         ) do
      {:ok, revision} -> persist_revision(decision, revision, state)
      {:error, reason} -> {:reply, {:error, revision_error(reason, decision)}, state}
    end
  end

  defp replay_revision(decision, accepted, payload, actor, opts, state) do
    case normalize_revision(
           decision,
           payload,
           actor,
           opts,
           state,
           accepted.prior_action_id,
           accepted.sequence - 1,
           accepted.decision_version
         ) do
      {:ok, replayed}
      when replayed.action_id == accepted.action_id and
             replayed.content_hash == accepted.content_hash ->
        next_state = Dispatch.maybe_schedule_after_answer(state, decision, false)
        {:reply, {:ok, revision_result(:duplicate, decision, accepted)}, next_state}

      {:ok, replayed} when replayed.action_id == accepted.action_id ->
        {:reply, {:error, {:conflict, {:idempotency_conflict, accepted.action_id}}}, state}

      {:ok, _replayed} ->
        {:reply, {:error, {:conflict, {:revision_token_conflict, accepted.action_id}}}, state}

      {:error, reason} ->
        {:reply, {:error, revision_error(reason, decision)}, state}
    end
  end

  defp normalize_revision(
         decision,
         payload,
         actor,
         opts,
         state,
         current_action_id,
         current_revision_sequence,
         decision_version \\ nil
       ) do
    decision_version = decision_version || decision.version
    addressed = Answers.request_version(state, decision.decision_id, decision_version)
    options = if addressed, do: addressed.options, else: decision.options
    now = Keyword.get(opts, :now, DateTime.utc_now())
    request = addressed || decision

    allow_delegated_human_required? =
      is_function(Map.get(state, :allow_reversible_human_required_answers)) and
        state.allow_reversible_human_required_answers.() == true

    normalization_opts = opts |> Keyword.put(:now, now) |> Keyword.put(:allow_reversible_human_required, allow_delegated_human_required?)

    answer_normalizer = fn answer_payload, _revision_opts ->
      Answers.normalize_answer(answer_payload, request, decision_version, options, actor, normalization_opts)
    end

    DecisionRevision.normalize(payload,
      decision_id: decision.decision_id,
      decision_version: decision_version,
      current_action_id: current_action_id,
      current_revision_sequence: current_revision_sequence,
      actor: actor,
      now: now,
      answer_normalizer: answer_normalizer,
      override: Keyword.get(opts, :override)
    )
  end

  defp revision_error({:revision_invalid, {:stale_action, correlation}}, decision),
    do: {:conflict, {:stale_action, Map.put(correlation, :revision_sequence, decision.revision_sequence)}}

  defp revision_error({:revision_invalid, {:stale_sequence, correlation}}, decision),
    do: {:conflict, {:stale_sequence, Map.put(correlation, :action_id, decision.active_action_id)}}

  defp revision_error({:revision_invalid, {:answer_invalid, {:stale_version, expected, current}}}, _decision),
    do: {:conflict, {:stale_version, expected, current}}

  defp revision_error(reason, _decision), do: reason

  defp persist_revision(decision, revision, state) do
    case Persistence.build_and_persist_event(:revision_recorded, decision, revision, revision.recorded_at, state) do
      {:ok, next_state, updated} ->
        send(self(), :reconcile_corrective_overrides)
        Answers.notify_operator_relay(revision.answer, updated, next_state)
        notify_premise_change(next_state, decision, revision)
        next_state = Settlement.ensure_superseded_revision_follow_ups(next_state, updated)
        current = Map.fetch!(next_state.current, updated.decision_id)
        next_state = Dispatch.maybe_schedule_after_answer(next_state, current, false)
        {:reply, {:ok, revision_result(:accepted, current, revision)}, next_state}

      {:error, reason} ->
        {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
    end
  end

  defp notify_premise_change(state, decision, revision) do
    # The orchestrator wires the notifier at boot; the store stays free of tracker IO.
    Map.get(state, :premise_notifier, fn _change -> :ok end).(%{
      decision_id: decision.decision_id,
      kind: :revised,
      old_answer: Decision.active_answer(decision),
      new_answer: revision.answer
    })
  end

  defp revision_result(status, decision, revision) do
    %{
      status: status,
      decision: decision,
      action: revision,
      revision_result: Map.get(decision.revision_outcomes, revision.action_id, %{result: :recorded}).result,
      dispatch_status: Withdrawals.dispatch_status(decision)
    }
  end

  @spec do_handle_revision_follow_up(term(), term(), term(), term()) :: term()
  def do_handle_revision_follow_up(decision_id, action_id, opts, state) do
    with {:ok, decision} <- Answers.fetch_decision(state, decision_id),
         {:ok, follow_up} <- fetch_revision_follow_up(decision, action_id),
         {:ok, actor} <- Answers.fetch_actor(opts) do
      case follow_up.handled_at do
        nil -> persist_follow_up_handled(state, decision, follow_up, actor, Keyword.get(opts, :detail))
        %DateTime{} -> {:reply, {:ok, follow_up_result(:duplicate, decision, follow_up)}, state}
      end
    else
      {:error, reason} -> {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
    end
  end

  defp fetch_revision_follow_up(decision, action_id) do
    case Map.get(decision.revision_follow_ups, action_id) do
      nil -> {:error, :follow_up_not_required}
      follow_up -> {:ok, follow_up}
    end
  end

  defp persist_follow_up_handled(state, decision, follow_up, actor, detail) do
    data = %{action_id: follow_up.action_id, slug: follow_up.slug, actor: actor, detail: detail}

    case Persistence.build_and_persist_event(:follow_up_handled, decision, data, DateTime.utc_now(), state) do
      {:ok, next_state, updated} ->
        next_state = Dispatch.maybe_schedule_revision_follow_up_resolution(next_state, updated, follow_up.action_id)
        handled = Map.fetch!(updated.revision_follow_ups, follow_up.action_id)
        {:reply, {:ok, follow_up_result(:accepted, updated, handled)}, next_state}

      {:error, reason} ->
        {:reply, {:error, reason}, AppendRecovery.retry_follow_up_append(state, decision, :follow_up_handled, data, reason)}
    end
  end

  defp follow_up_result(status, decision, follow_up) do
    %{
      status: status,
      decision_id: decision.decision_id,
      action_id: follow_up.action_id,
      slug: follow_up.slug,
      handled_at: follow_up.handled_at
    }
  end
end
