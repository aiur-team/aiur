defmodule Aiur.DecisionStore.Requests do
  @moduledoc false

  require Logger

  alias Aiur.Commands.{OptionMedia, RequestAttributes, SuggestedResponses}
  alias Aiur.Decision
  alias Aiur.DecisionCommandType
  alias Aiur.DecisionProjection.AuthorityReclassification
  alias Aiur.DecisionStore.Answers
  alias Aiur.DecisionStore.Audit
  alias Aiur.DecisionStore.CreatorOverlap
  alias Aiur.DecisionStore.Dedup
  alias Aiur.DecisionStore.Persistence
  alias Aiur.DecisionStore.ReviewRounds
  alias Aiur.DecisionStore.Siblings
  alias Aiur.DecisionStore.StalledRootEpisodes
  alias Aiur.DecisionValidation
  alias Aiur.Events
  alias Aiur.ExecutorCommandAttention
  alias Aiur.ExecutorEvents

  @spec handle_executor_escalation(term(), term(), term()) :: term()
  def handle_executor_escalation(decision_id, payload, state) do
    expected_version = Map.get(payload, :expected_version, Map.get(payload, "expected_version"))
    executor_id = present_executor_field(payload, :executor_id)
    reason = present_executor_field(payload, :reason)

    with true <- is_integer(expected_version) and expected_version > 0,
         executor_id when is_binary(executor_id) <- executor_id,
         reason when is_binary(reason) <- reason,
         {:ok, decision} <- Answers.fetch_decision(state, decision_id),
         :ok <- validate_executor_escalation(decision, expected_version) do
      record_executor_escalation(state, decision, executor_id, reason)
    else
      false -> {:reply, {:error, :invalid_expected_version}, state}
      nil -> {:reply, {:error, :invalid_escalation}, state}
      {:error, reason} -> {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
    end
  end

  @spec handle_authority_reclassification(term(), term(), term()) :: term()
  def handle_authority_reclassification(decision_id, payload, state) do
    expected_version = Map.get(payload, :expected_version, Map.get(payload, "expected_version"))
    executor_id = present_executor_field(payload, :executor_id)
    rationale = present_executor_field(payload, :rationale)

    with true <- is_integer(expected_version) and expected_version > 0,
         executor_id when is_binary(executor_id) <- executor_id,
         rationale when is_binary(rationale) <- rationale,
         {:ok, decision} <- Answers.fetch_decision(state, decision_id),
         :ok <- validate_reclassification(decision, expected_version),
         {:ok, next_state, updated} <- persist_reclassification(state, decision, executor_id, rationale) do
      {:reply, {:ok, %{status: :accepted, decision: updated}}, next_state}
    else
      false -> {:reply, {:error, :invalid_expected_version}, state}
      nil -> {:reply, {:error, :invalid_reclassification}, state}
      {:error, reason} -> {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
    end
  end

  defp validate_reclassification(decision, expected_version) do
    cond do
      decision.version != expected_version ->
        {:error, {:stale_version, expected_version, decision.version}}

      decision.authority != :human_required ->
        {:error, {:not_human_required, decision.authority}}

      not AuthorityReclassification.reclassifiable?(decision) ->
        {:error, :human_required_basis_cannot_be_reclassified}

      is_nil(decision.answer) and decision.decision_status in [:open, :deferred] ->
        :ok

      true ->
        {:error, {:not_open, decision.decision_status}}
    end
  end

  defp persist_reclassification(state, decision, executor_id, rationale) do
    data = %{
      actor: %{kind: :executor, id: executor_id},
      authority: :supervisor_allowed,
      detail: rationale,
      expected_version: decision.version
    }

    case Persistence.build_and_persist_event(:authority_reclassified, decision, data, DateTime.utc_now(), state) do
      {:ok, next_state, updated} -> {:ok, next_state, updated}
      {:error, reason} -> {:error, reason}
    end
  end

  # "The Executor decided" and "the Executor deferred to the human" are both
  # decisions about the same Command, so both are appended to the same durable
  # event log before any alert is attempted. The alert marker can be cleaned
  # up, replaced, or lost; the DecisionEvent is what makes the escalation
  # auditable and attributable afterwards.
  defp record_executor_escalation(state, decision, executor_id, reason) do
    if executor_escalation_recorded?(state, decision) do
      open_and_reply(state, decision, executor_id, reason)
    else
      data = %{actor: %{kind: :executor, id: executor_id}, detail: reason}

      case Persistence.build_and_persist_event(:executor_escalated, decision, data, DateTime.utc_now(), state) do
        {:ok, next_state, updated} -> open_and_reply(next_state, updated, executor_id, reason)
        {:error, reason} -> {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
      end
    end
  end

  # Re-escalating an already-recorded Command version is a no-op append: the
  # attention opener is separately idempotent and reports `:already_open`.
  defp executor_escalation_recorded?(state, decision) do
    state.audit_history
    |> Map.get(decision.decision_id, [])
    |> Enum.any?(&(&1.type == :executor_escalated and &1.decision_version == decision.version))
  end

  defp open_and_reply(state, decision, executor_id, reason) do
    case open_executor_attention(state, decision, executor_id, reason) do
      {:ok, status} -> {:reply, {:ok, %{status: status, decision: decision}}, state}
      {:error, failure} -> {:reply, {:error, failure}, state}
    end
  end

  defp validate_executor_escalation(decision, expected_version) do
    cond do
      decision.version != expected_version ->
        {:error, {:stale_version, expected_version, decision.version}}

      not is_nil(decision.answer) ->
        {:error, :already_answered}

      decision.decision_status not in [:open, :deferred] ->
        {:error, {:not_open, decision.decision_status}}

      true ->
        :ok
    end
  end

  defp open_executor_attention(state, decision, executor_id, reason) do
    state.executor_attention_opener.(decision, executor_id, reason)
  rescue
    error -> {:error, {:attention_unavailable, Exception.message(error)}}
  catch
    :exit, reason -> {:error, {:attention_unavailable, reason}}
  end

  defp present_executor_field(payload, key) do
    case Map.get(payload, key, Map.get(payload, Atom.to_string(key))) do
      value when is_binary(value) ->
        case String.trim(value) do
          "" -> nil
          value -> value
        end

      _value ->
        nil
    end
  end

  @spec handle_request(term(), term(), term()) :: term()
  def handle_request(payload, opts, state) do
    opts = put_reconcile_source(opts)

    with {:ok, requested_version} <- fetch_requested_version(payload),
         {:ok, opts} <- RequestAttributes.normalize_opts(opts),
         {:ok, opts} <- RequestAttributes.put_tags(opts, payload),
         {:ok, decision} <- DecisionValidation.normalize(payload, opts),
         :ok <- validate_workflow_kind(decision, opts),
         :ok <- SuggestedResponses.validate(decision, opts),
         :ok <- OptionMedia.validate(decision, opts) do
      apply_request(decision, requested_version, state, opts)
    else
      {:error, reason} -> {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
    end
  end

  defp put_reconcile_source(opts) do
    if opts[:reconcile_stalled_root] in [:create, :update, :recover],
      do: Keyword.put(opts, :source, %{agent_id: DecisionCommandType.stalled_root_source()}),
      else: opts
  end

  defp apply_request(decision, requested_version, state, opts) do
    decision = StalledRootEpisodes.current(decision, state.current, opts[:reconcile_stalled_root])

    if opts[:reconcile_stalled_root] == :recover do
      StalledRootEpisodes.recover(decision, state)
    else
      decision
      |> evaluate_and_apply(requested_version, state, opts)
      |> SuggestedResponses.warn_once(state, opts)
    end
  end

  defp validate_workflow_kind(%Decision{kind: "workflow_gate"}, opts) do
    if opts[:workflow_gate?] == true, do: :ok, else: {:error, {:decision_invalid, {:kind, :reserved}}}
  end

  defp validate_workflow_kind(_decision, _opts), do: :ok

  @spec fetch_requested_version(term(), term()) :: term()
  def fetch_requested_version(payload, default \\ 1) do
    case raw_version(payload) do
      nil -> {:ok, default}
      version when is_integer(version) and version > 0 -> {:ok, version}
      _other -> {:error, {:version, :invalid_type}}
    end
  end

  @spec raw_version(term()) :: term()
  def raw_version(payload), do: Map.get(payload, "version", Map.get(payload, :version))

  @spec evaluate_and_apply(term(), term(), term(), keyword()) :: term()
  def evaluate_and_apply(decision, requested_version, state, opts \\ []) do
    case evaluate(decision, requested_version, state, opts) do
      {:creator_overlap, existing, status} ->
        link = %{command_path: CreatorOverlap.link(existing.decision_id), status: status}
        {:reply, {:ok, %{status: :duplicate, decision: existing, creator_overlap: link}}, state}

      {:duplicate, existing} ->
        {:reply, {:ok, %{status: :duplicate, decision: existing}}, state}

      {:reject, reason} ->
        {:reply, {:error, {:conflict, reason}}, state}

      {:accept, decision} ->
        accept(decision, state, opts)

      {:review_update, merged, attrs} ->
        accept(merged, state, attrs)

      {:supersede_expired, decision, expired} ->
        accept_expired_reraise(decision, expired, state, opts)
    end
  end

  # Persist and publish the replacement before retiring the old expired row.
  # If the replacement append fails, the existing answerable record stays
  # available for an Executor instead of being lost to a premature moot.
  defp accept_expired_reraise(decision, expired, state, opts) do
    case accept(decision, state, opts) do
      {:reply, {:ok, result}, accepted_state} ->
        case Dedup.moot_expired_reraise(accepted_state, expired, decision) do
          {:ok, next_state} -> {:reply, {:ok, result}, next_state}
          {:error, reason} -> {:reply, {:ok, result}, Persistence.journal_failure_state(accepted_state, reason)}
        end

      other ->
        other
    end
  end

  defp evaluate(decision, requested_version, state, opts) do
    case Map.get(state.current, decision.decision_id) do
      nil -> evaluate_fresh(decision, requested_version, state, opts)
      existing -> evaluate_update(decision, requested_version, existing, opts)
    end
  end

  defp evaluate_update(decision, requested_version, existing, opts) do
    existing_root? = DecisionCommandType.stalled_root?(existing)
    requested_root? = DecisionCommandType.stalled_root?(decision)

    cond do
      existing_root? and requested_root? and opts[:reconcile_stalled_root] in [:create, :update] ->
        reconcile_root(decision, existing, opts[:reconcile_stalled_root])

      existing_root? or requested_root? ->
        {:reject, :stalled_root_conflict}

      true ->
        evaluate_against_existing(decision, requested_version, existing)
    end
  end

  defp reconcile_root(decision, existing, :update) do
    if existing.decision_status in [:open, :deferred] and is_nil(existing.answer) and existing.content_hash != decision.content_hash,
      do: {:accept, %{decision | version: existing.version + 1}},
      else: {:duplicate, existing}
  end

  defp reconcile_root(_decision, existing, :create), do: {:duplicate, existing}

  defp evaluate_fresh(decision, 1, state, opts) do
    if decision.kind == "workflow_gate" or (opts[:reconcile_stalled_root] in [:create, :update] and DecisionCommandType.stalled_root?(decision)) do
      {:accept, decision}
    else
      evaluate_new_request(decision, state, opts)
    end
  end

  defp evaluate_fresh(_decision, requested_version, _state, _opts),
    do: {:reject, {:version_gap, requested_version, nil}}

  # A review card's identity is its ticket round, so wording-based dedup does not apply.
  defp evaluate_new_request(decision, state, opts) do
    case ReviewRounds.evaluate(decision, opts, state.current) do
      :not_review -> evaluate_question(decision, state, opts)
      :new -> {:accept, %{decision | version: 1}}
      {:update, merged, attrs} -> {:review_update, merged, attrs}
      outcome -> outcome
    end
  end

  defp evaluate_question(decision, state, opts) do
    case CreatorOverlap.find(decision, opts, state.current) do
      {prior, status} -> {:creator_overlap, prior, status}
      :ineligible -> evaluate_creation_duplicate(decision, state)
      :distinct -> accept_fresh(decision, state)
    end
  end

  defp evaluate_creation_duplicate(decision, state) do
    case Dedup.find_creation_duplicate(decision, state) do
      nil ->
        accept_fresh(decision, state)

      existing ->
        {:duplicate, existing}
    end
  end

  defp accept_fresh(decision, state) do
    decision = %{decision | version: 1}

    case Dedup.find_expired_reraise_duplicate(decision, state) do
      nil -> {:accept, decision}
      expired -> {:supersede_expired, decision, expired}
    end
  end

  defp evaluate_against_existing(decision, requested_version, existing) do
    case identical_expired_retry(decision, requested_version, existing) do
      true -> {:accept, %{decision | version: existing.version + 1}}
      false -> evaluate_existing_version(decision, requested_version, existing)
    end
  end

  defp identical_expired_retry(decision, requested_version, existing) do
    decision.ticket.identifier != "executor" and expired_unanswered_blocking?(existing) and requested_version == existing.version and
      decision.content_hash == existing.content_hash
  end

  defp evaluate_existing_version(decision, requested_version, existing) do
    cond do
      requested_version == existing.version + 1 ->
        {:accept, %{decision | version: requested_version}}

      requested_version == existing.version and decision.content_hash == existing.content_hash ->
        {:duplicate, existing}

      requested_version == existing.version ->
        {:reject, {:idempotency_conflict, requested_version}}

      requested_version < existing.version ->
        {:reject, {:stale_version, requested_version, existing.version}}

      true ->
        {:reject, {:version_gap, requested_version, existing.version}}
    end
  end

  defp expired_unanswered_blocking?(decision) do
    decision.decision_status == :expired and decision.blocking and is_nil(decision.answer)
  end

  @spec accept(term(), term(), keyword()) :: term()
  def accept(decision, state, opts \\ []) do
    case Events.reserve_durable_id() do
      {:ok, event_id} -> persist_replacement(decision, opts, event_id, state)
      {:error, :not_durable} -> {:reply, {:error, :event_id_not_durable}, state}
    end
  end

  defp persist_replacement(decision, opts, event_id, state) do
    attrs = RequestAttributes.from_opts(opts)
    tags = Map.get(attrs, :tags, [])
    origin = Map.get(attrs, :origin)

    case Persistence.persist_and_notify({decision, attrs}, event_id, state) do
      {:reply, {:ok, %{decision: %Decision{version: 1, tags: ^tags} = created}} = result, %{writable?: true} = next_state}
      when is_nil(origin) or created.origin == origin ->
        {:reply, result, next_state |> ReviewRounds.supersede(created) |> Siblings.supersede_creator_commands(created)}

      reply ->
        reply
    end
  end

  @spec resolve_executor_escalation(term()) :: term()
  def resolve_executor_escalation(decision) do
    case ExecutorCommandAttention.resolve(decision) do
      :ok -> :ok
      {:error, reason} -> Logger.warning("aiur_decision_store phase=executor_escalation_resolution_failed reason=#{inspect(reason)}")
    end
  rescue
    error -> Logger.warning("aiur_decision_store phase=executor_escalation_resolution_failed error=#{Exception.message(error)}")
  end

  @spec reconcile_deferred_executor_notifications(term()) :: term()
  def reconcile_deferred_executor_notifications(state) do
    state.current
    |> Map.values()
    |> Enum.filter(&(&1.decision_status == :deferred))
    |> Enum.each(&notify_deferred_executor/1)
  end

  @spec reconcile_requested_executor_notifications(term()) :: term()
  def reconcile_requested_executor_notifications(state) do
    decisions =
      state.current
      |> Map.values()
      |> Enum.filter(&(&1.decision_status in [:open, :deferred]))

    reconcile_requested_executor_notifications(decisions, state)
  end

  defp reconcile_requested_executor_notifications(decisions, state) do
    case state.executor_request_boot_reconciler.(decisions) do
      {:ok, _published_count} ->
        :ok

      {:error, reason} ->
        Logger.warning("aiur_decision_store phase=executor_request_reconciliation_failed reason=#{inspect(reason)}")
        Enum.each(decisions, &Audit.schedule_executor_request_retry(&1, state, 0))
    end
  rescue
    error ->
      Logger.warning("aiur_decision_store phase=executor_request_reconciliation_failed error=#{Exception.message(error)}")
      Enum.each(decisions, &Audit.schedule_executor_request_retry(&1, state, 0))
  catch
    :exit, reason ->
      Logger.warning("aiur_decision_store phase=executor_request_reconciliation_failed exit=#{inspect(reason)}")
      Enum.each(decisions, &Audit.schedule_executor_request_retry(&1, state, 0))
  end

  @spec notify_deferred_executor(term(), String.t() | nil) :: term()
  def notify_deferred_executor(decision, note \\ nil) do
    case ExecutorEvents.publish_deferred(decision, note: note) do
      {:ok, _id, _subscribers} -> :ok
      {:error, reason} -> Logger.warning("aiur_decision_store phase=executor_notification_failed reason=#{inspect(reason)}")
    end
  rescue
    error -> Logger.warning("aiur_decision_store phase=executor_notification_failed error=#{Exception.message(error)}")
  end

  @spec lifecycle_slug(term()) :: term()
  def lifecycle_slug(:routed), do: "routed"
  def lifecycle_slug(:escalated), do: "escalated"
  def lifecycle_slug(:human_needed), do: "human-needed"
  def lifecycle_slug(:executor_acknowledged), do: "executor-acknowledged"
  def lifecycle_slug(:executor_claimed), do: "executor-claimed"
  def lifecycle_slug(:executor_claim_released), do: "executor-claim-released"
  def lifecycle_slug(:native_released), do: "native-released"
  def lifecycle_slug(:request_attributed), do: "request-attributed"
  def lifecycle_slug(:requester_notified), do: "requester-notified"
  def lifecycle_slug(:answer_recorded), do: "answered"
  def lifecycle_slug(:pending_for_session), do: "pending-for-session"
  def lifecycle_slug(:session_started), do: "session-started"
  def lifecycle_slug(:answer_comment_published), do: "answer-comment-published"
  def lifecycle_slug(:decision_expired), do: "expired"
  def lifecycle_slug(:decision_mooted), do: "mooted"
  def lifecycle_slug(:stalled_root_recovered), do: lifecycle_slug(:decision_mooted)
  def lifecycle_slug(:decision_dismissed), do: "dismissed"
  def lifecycle_slug(:decision_deferred), do: "deferred"
  def lifecycle_slug(:executor_escalated), do: "executor-escalated"
  def lifecycle_slug(:authority_reclassified), do: "authority-reclassified"
  def lifecycle_slug(:enriched), do: "enriched"
  def lifecycle_slug(:revision_recorded), do: "revision-recorded"
  def lifecycle_slug(:dispatch_queued), do: "queued"
  def lifecycle_slug(:dispatch_outcome_unknown), do: "dispatch-outcome-unknown"
  def lifecycle_slug(:revision_dispatched), do: "revision-dispatched"
  def lifecycle_slug(:revision_no_longer_applicable), do: "revision-no-longer-applicable"
  def lifecycle_slug(:follow_up_required), do: "revision-follow-up-required"
  def lifecycle_slug(:follow_up_handled), do: "revision-follow-up-handled"
  def lifecycle_slug(:handed_off), do: "handed-off"
  def lifecycle_slug(:delivered), do: "delivered"
  def lifecycle_slug(:restored), do: "restored"
  def lifecycle_slug(:consumed), do: "consumed"
  def lifecycle_slug(:failed), do: "failed"
  def lifecycle_slug(:acknowledged), do: "acknowledged"
  def lifecycle_slug(:override_successor_ticket), do: "override-successor-ticket"
  def lifecycle_slug(:override_corrective_ticket), do: "override-corrective-ticket"
  def lifecycle_slug(:override_corrective_implemented), do: "override-corrective-implemented"
  def lifecycle_slug(:override_corrective_failed), do: "override-corrective-failed"
  def lifecycle_slug(:override_corrective_closed), do: "override-corrective-closed"
  def lifecycle_slug(:override_corrective_recovered), do: "override-corrective-recovered"
  def lifecycle_slug(:override_resume_state), do: "override-resume-state"
  def lifecycle_slug(:override_prompt_delivered), do: "override-prompt-delivered"
  def lifecycle_slug(:override_merge_settled), do: "override-merge-settled"
  def lifecycle_slug(:override_worker_handoff), do: "override-worker-handoff"
  def lifecycle_slug(:override_implemented), do: "override-implemented"
  def lifecycle_slug(:resolved), do: "resolved"
end
