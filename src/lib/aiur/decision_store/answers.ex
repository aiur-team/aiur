defmodule Aiur.DecisionStore.Answers do
  @moduledoc false

  alias Aiur.DecisionCommandType

  require Logger

  alias Aiur.Commands.ActorSource
  alias Aiur.Commands.Media
  alias Aiur.Commands.{NativeAnswer, WorkflowGate}
  alias Aiur.Commands.Overrides
  alias Aiur.Commands.Requester
  alias Aiur.Commands.Routing.Policy
  alias Aiur.Decision
  alias Aiur.DecisionAnswer
  alias Aiur.DecisionAuthority
  alias Aiur.DecisionStore.Claims
  alias Aiur.DecisionStore.Dedup
  alias Aiur.DecisionStore.Dispatch
  alias Aiur.DecisionStore.Persistence
  alias Aiur.DecisionStore.Siblings
  alias Aiur.DecisionStore.Withdrawals

  @spec handle_answer(term(), term(), term(), term()) :: term()
  def handle_answer(decision_id, payload, opts, state) do
    with {:ok, decision} <- fetch_decision(state, decision_id),
         :ok <- require_answerable_for_existing_answer(decision, state),
         {:ok, actor} <- fetch_actor(opts),
         :ok <- require_relay_enabled(actor, state),
         :ok <- Claims.check_actor(decision, actor, DateTime.utc_now()) do
      accept_or_replay_answer(decision, payload, actor, opts, state)
    else
      {:error, reason} -> {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
    end
  end

  # Once the current same-ticket Command is answered, its answer remains
  # actionable even if a newer Command mooted the request. The creator's
  # verdict belongs to the originating round and is still delivered with its
  # original decision/action correlation.
  defp require_answerable_for_existing_answer(%Decision{answer: %DecisionAnswer{}}, _state), do: :ok

  defp require_answerable_for_existing_answer(decision, state), do: require_answerable(decision, state)

  defp require_answerable(%Decision{decision_status: :moot, decision_id: decision_id}, %{audit_history: history}) do
    if superseded_creator_command?(Map.get(history, decision_id, [])), do: :ok, else: {:error, {:conflict, :moot}}
  end

  defp require_answerable(decision, _state), do: require_answerable(decision)

  defp superseded_creator_command?(events) do
    events
    |> Enum.reverse()
    |> Enum.find(&(&1.type in [:decision_mooted, :stalled_root_recovered]))
    |> case do
      %{type: :decision_mooted, data: %{reason_class: "superseded", actor: %{id: actor_id}}} when is_binary(actor_id) ->
        String.starts_with?(actor_id, "superseded-by:")

      _event ->
        false
    end
  end

  @doc false
  @spec require_relay_enabled(map(), map()) :: :ok | {:error, term()}
  def require_relay_enabled(actor, state) do
    kind = Map.get(actor, :kind, Map.get(actor, "kind"))
    if kind in [:operator_relayed, "operator_relayed"] and state.relay_enabled.() != true, do: {:error, {:answer_invalid, {:operator_relay, :disabled}}}, else: :ok
  end

  @doc false
  @spec notify_operator_relay(DecisionAnswer.t(), Decision.t(), map()) :: term()
  def notify_operator_relay(%DecisionAnswer{actor: %{kind: :operator_relayed}} = answer, decision, state),
    do: state.relay_notifier.(decision, answer)

  def notify_operator_relay(_answer, _decision, _state), do: :ok

  @doc false
  @spec consume_pending_for_session(String.t(), String.t(), [String.t()], term()) :: term()
  def consume_pending_for_session(ticket_identifier, session_id, action_ids, state) do
    action_ids = MapSet.new(action_ids)

    state.current
    |> Map.values()
    |> Enum.filter(&(Overrides.target_ticket(&1).identifier == ticket_identifier and &1.pending_for_session? and MapSet.member?(action_ids, &1.active_action_id)))
    |> Enum.reduce(state, fn decision, acc ->
      case Persistence.build_and_persist_event(:session_started, decision, %{action_id: decision.active_action_id, session_id: session_id}, DateTime.utc_now(), acc) do
        {:ok, next_state, _updated} -> next_state
        {:error, reason} -> Persistence.journal_failure_state(acc, reason)
      end
    end)
  end

  @doc false
  @spec handle_ticket_comment_published(String.t(), String.t(), term()) :: term()
  def handle_ticket_comment_published(decision_id, action_id, state) do
    case Map.get(state.current, decision_id) do
      %Decision{answer: %{action_id: ^action_id}, ticket_comment_status: :pending} = decision ->
        data = %{action_id: action_id}

        case Persistence.build_and_persist_event(:answer_comment_published, decision, data, DateTime.utc_now(), state) do
          {:ok, next_state, _updated} -> next_state
          {:error, reason} -> Persistence.journal_failure_state(state, reason)
        end

      _already_published_or_replaced ->
        state
    end
  end

  defp accept_or_replay_answer(%Decision{answer: nil} = decision, payload, actor, opts, state) do
    case require_answerable(decision, state) do
      :ok -> accept_answer(decision, payload, actor, opts, state)
      {:error, reason} -> {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
    end
  end

  defp accept_or_replay_answer(%Decision{answer: %DecisionAnswer{}} = decision, payload, actor, opts, state) do
    replay_answer(decision, payload, actor, opts, state)
  end

  @spec fetch_decision(term(), term()) :: term()
  def fetch_decision(state, decision_id) do
    case Map.fetch(state.current, decision_id) do
      {:ok, decision} -> {:ok, decision}
      :error -> {:error, :not_found}
    end
  end

  @spec require_answerable(term()) :: term()
  # An expired unanswered blocking Command remains actionable: the agent may
  # still be waiting on its answer, so expiry must not remove that path.
  def require_answerable(%Decision{decision_status: :expired, answer: nil, blocking: false}), do: :ok
  def require_answerable(%Decision{decision_status: :expired, blocking: true, answer: nil}), do: :ok

  def require_answerable(%Decision{decision_status: status}) when status in [:expired, :moot, :resolved, :dismissed],
    do: {:error, {:conflict, status}}

  def require_answerable(%Decision{}), do: :ok

  @spec fetch_actor(term()) :: term()
  def fetch_actor(opts) do
    case Keyword.fetch(opts, :actor) do
      {:ok, actor} when is_map(actor) ->
        actor = Map.put(actor, :source, ActorSource.from_opts(opts))

        case DecisionAnswer.normalize_actor(actor) do
          {:ok, normalized} -> {:ok, normalized}
          {:error, reason} -> {:error, {:answer_invalid, reason}}
        end

      _other ->
        {:error, {:answer_invalid, {:actor, :missing}}}
    end
  end

  defp accept_answer(decision, payload, actor, opts, state) do
    opts = Keyword.put(opts, :allow_reversible_human_required, delegated_human_required?(decision, state))

    case normalize_answer(payload, decision, decision.version, decision.options, actor, opts) do
      {:ok, answer} -> persist_answer(decision, answer, state)
      {:error, reason} -> {:reply, {:error, answer_error(reason)}, state}
    end
  end

  defp replay_answer(decision, payload, actor, opts, state) do
    accepted = decision.answer
    addressed = request_version(state, decision.decision_id, accepted.decision_version) || decision
    opts = Keyword.put(opts, :allow_reversible_human_required, delegated_human_required?(addressed, state))

    case normalize_answer(payload, addressed, accepted.decision_version, addressed.options, actor, opts) do
      {:ok, replayed} -> evaluate_answer_replay(decision, accepted, replayed, state)
      {:error, reason} -> {:reply, {:error, answer_error(reason)}, state}
    end
  end

  @spec normalize_answer(term(), term(), term(), term(), term(), term()) :: term()
  def normalize_answer(payload, request, decision_version, options, actor, opts) do
    with {:ok, answer} <-
           DecisionAnswer.normalize(payload,
             decision_id: request.decision_id,
             decision_version: decision_version,
             options: options,
             command_media: Media.index(request.media, options),
             actor: actor,
             supervisor_basis: Keyword.get(opts, :supervisor_basis),
             ticket_comment_pending?: not DecisionCommandType.stalled_root?(request),
             now: Keyword.get(opts, :now, DateTime.utc_now())
           ),
         :ok <- NativeAnswer.validate(request, answer),
         :ok <- WorkflowGate.validate_answer(request, answer),
         :ok <- validate_requester_actor(actor, request),
         :ok <- validate_answer_policy_context(answer, request, opts) do
      {:ok, answer}
    end
  end

  defp validate_answer_policy_context(
         %DecisionAnswer{
           actor: %{kind: :supervisor},
           supervisor_basis: %{policy_basis: policy_basis}
         },
         %Decision{} = request,
         _opts
       ) do
    request_kind = request.kind && String.downcase(String.trim(request.kind))

    if policy_basis.authority == request.authority and policy_basis.kind == request_kind and
         policy_basis.reversibility == request.reversibility do
      :ok
    else
      {:error, {:answer_invalid, {:supervisor_basis, :decision_mismatch}}}
    end
  end

  defp validate_answer_policy_context(%DecisionAnswer{actor: %{kind: :supervisor}}, %Decision{}, _opts),
    do: {:error, {:answer_invalid, {:supervisor_basis, :decision_mismatch}}}

  defp validate_answer_policy_context(%DecisionAnswer{actor: %{kind: :executor}}, request, opts) do
    if Policy.executor_may_answer?(request) or delegated_human_required?(request, opts), do: :ok, else: executor_scope_error(request)
  end

  defp validate_answer_policy_context(%DecisionAnswer{}, %Decision{}, _opts), do: :ok

  defp delegated_human_required?(%{authority: :human_required, reversibility: :reversible, context: context}, opts) when is_list(opts) do
    Keyword.get(opts, :allow_reversible_human_required) == true and delegated_basis_allowed?(context)
  end

  defp delegated_human_required?(%{authority: :human_required, reversibility: :reversible, context: context}, %{allow_reversible_human_required: true}) do
    delegated_basis_allowed?(context)
  end

  defp delegated_human_required?(%{authority: :human_required, reversibility: :reversible, context: context}, state) do
    enabled = is_function(Map.get(state, :allow_reversible_human_required_answers)) and state.allow_reversible_human_required_answers.() == true
    enabled and delegated_basis_allowed?(context)
  end

  defp delegated_human_required?(_decision, _state), do: false

  defp delegated_basis_allowed?(context) do
    Map.get(context || %{}, :authority_basis, Map.get(context || %{}, "authority_basis")) not in [
      :product,
      :spend,
      :external_publication,
      :security,
      "product",
      "spend",
      "external_publication",
      "security"
    ]
  end

  @doc false
  @spec validate_requester_actor(map(), Decision.t()) :: :ok | {:error, term()}
  def validate_requester_actor(%{kind: kind}, %{kind: "optimizer_recommendation"}) when kind != :operator,
    do: {:error, {:answer_invalid, {:actor, :operator_required}}}

  def validate_requester_actor(%{kind: :executor}, request) do
    if Requester.executor?(request), do: {:error, {:answer_invalid, {:executor_scope, :executor_originated}}}, else: :ok
  end

  def validate_requester_actor(_actor, _request), do: :ok

  defp executor_scope_error(request) do
    if DecisionAuthority.executor_authority_answerable?(request),
      do: {:error, {:answer_invalid, {:executor_scope, {:reversibility, request.reversibility}}}},
      else: {:error, {:answer_invalid, {:executor_scope, {:authority, request.authority}}}}
  end

  defp answer_error({:answer_invalid, {:stale_version, expected, current}}),
    do: {:conflict, {:stale_version, expected, current}}

  defp answer_error(reason), do: reason

  @spec request_version(term(), term(), term()) :: term()
  def request_version(state, decision_id, version) do
    state.history
    |> Map.get(decision_id, [])
    |> Enum.find(&(&1.version == version))
    |> restore_request_attributes(Map.get(state.current, decision_id))
  end

  # Attribution is an append-only fact at the same request version, outside v1 history.
  defp restore_request_attributes(nil, _current), do: nil
  defp restore_request_attributes(request, nil), do: request

  defp restore_request_attributes(request, current),
    do: Map.merge(request, Map.take(current, [:native, :questions, :requester, :origin, :short_label, :tags]))

  defp evaluate_answer_replay(decision, accepted, replayed, state) do
    cond do
      replayed.action_id == accepted.action_id and replayed.content_hash == accepted.content_hash ->
        next_state = Dispatch.maybe_schedule_after_answer(state, decision, false)

        schedule_ticket_comment(decision, state.answer_comment_publisher)

        {:reply,
         {:ok,
          %{
            status: :duplicate,
            decision: decision,
            action: accepted,
            dispatch_status: Withdrawals.dispatch_status(decision)
          }}, next_state}

      replayed.action_id == accepted.action_id ->
        {:reply, {:error, {:conflict, {:idempotency_conflict, accepted.action_id}}}, state}

      true ->
        {:reply, {:error, {:conflict, {:already_decided, accepted.action_id}}}, state}
    end
  end

  defp persist_answer(decision, answer, state) do
    case Persistence.build_and_persist_event(:answer_recorded, decision, answer, answer.accepted_at, state) do
      {:ok, next_state, updated} ->
        notify_operator_relay(answer, updated, next_state)
        schedule_ticket_comment(updated, state.answer_comment_publisher)

        next_state =
          next_state
          |> maybe_schedule_late_answer_corrective(updated, answer)
          |> Dispatch.maybe_schedule_after_answer(updated, false)
          |> Dedup.supersede_duplicates(updated)
          |> Siblings.moot_if_rejected(updated, answer)

        {:reply,
         {:ok,
          %{
            status: :accepted,
            decision: updated,
            action: answer,
            dispatch_status: Withdrawals.dispatch_status(updated)
          }}, next_state}

      {:error, reason} ->
        {:reply, {:error, reason}, Persistence.journal_failure_state(state, reason)}
    end
  end

  defp maybe_schedule_late_answer_corrective(state, %Decision{blocking: false, default_applied: %{option_id: default}}, %DecisionAnswer{selected_option_id: selected} = answer)
       when is_binary(selected) and selected != default do
    send(self(), {:reconcile_late_answer_corrective, answer.action_id})
    state
  end

  defp maybe_schedule_late_answer_corrective(state, %Decision{blocking: false, default_applied: %{option_id: _default}}, %DecisionAnswer{selected_option_id: nil, custom_response: response} = answer)
       when is_binary(response) and response != "" do
    send(self(), {:reconcile_late_answer_corrective, answer.action_id})
    state
  end

  defp maybe_schedule_late_answer_corrective(state, _decision, _answer), do: state

  @doc false
  @spec schedule_ticket_comment(Decision.t(), (Decision.t() -> term()) | nil) :: :ok
  def schedule_ticket_comment(_decision, nil), do: :ok

  def schedule_ticket_comment(decision, publisher) do
    unless DecisionCommandType.stalled_root?(decision), do: start_ticket_comment_task(decision, publisher, self())
    :ok
  end

  defp start_ticket_comment_task(decision, publisher, store) do
    Task.Supervisor.start_child(Aiur.TaskSupervisor, fn ->
      case publish_ticket_comment(decision, publisher, [0, 1_000, 5_000, 30_000]) do
        :ok -> send(store, {:answer_comment_published, decision.decision_id, decision.answer.action_id})
        :error -> :ok
      end
    end)
  end

  defp publish_ticket_comment(decision, publisher, [0 | rest]) do
    publish_ticket_comment_attempt(decision, publisher, rest)
  end

  defp publish_ticket_comment(decision, publisher, [delay | rest]) when delay > 0 do
    Process.sleep(delay)
    publish_ticket_comment_attempt(decision, publisher, rest)
  end

  defp publish_ticket_comment(decision, _publisher, []) do
    Logger.error("aiur_decision_answer_comment phase=retries_exhausted decision_id=#{decision.decision_id}")
    :error
  end

  defp publish_ticket_comment_attempt(decision, publisher, rest) do
    case publisher.(decision) do
      :ok ->
        :ok

      {:error, reason} ->
        Logger.warning("aiur_decision_answer_comment phase=publish_failed decision_id=#{decision.decision_id} reason_class=#{safe_failure_class(reason)}")
        publish_ticket_comment(decision, publisher, rest)

      other ->
        Logger.warning("aiur_decision_answer_comment phase=publish_failed decision_id=#{decision.decision_id} result_class=#{safe_failure_class(other)}")
        publish_ticket_comment(decision, publisher, rest)
    end
  end

  defp safe_failure_class(reason) when is_atom(reason), do: reason
  defp safe_failure_class({kind, _detail}) when is_atom(kind), do: kind
  defp safe_failure_class({kind, _class, _detail}) when is_atom(kind), do: kind
  defp safe_failure_class(_reason), do: :unknown
end
