defmodule Aiur.Decision do
  @moduledoc """
  Optional v2 request attribution (`requester`, `origin`, `native`, `questions`,
  `short_label`, `tags`) is projected from a separate fact, never the v1 snapshot.

  Canonical, versioned Decision representation. `Aiur.DecisionValidation`
  normalizes an untrusted `decision.requested` payload into this struct;
  `Aiur.DecisionStore` is the only writer of accepted values.

  Schema version 1 request fields and lifecycle projection fields:

    * `decision_id` — canonical identity, scoped by trusted ticket context
      (see `Aiur.DecisionValidation`). Stable across versions/replays.
    * `source_id` — the agent-proposed identity from the raw payload,
      preserved for correlation; never used as the canonical identity.
    * `version` — starts at 1; an accepted append-only enrichment or
      Executor authority reclassification increments it by exactly 1.
    * `ticket` — `%{identifier, title, url}`, injected from trusted
      runtime context, never from the raw agent payload.
    * `source` — `%{agent_id, session_id, event_id}`.
    * `kind` — free-form bounded category string (e.g. "architecture",
      "destructive_op", "credential", "product").
    * `authority` — `:human_required | :supervisor_allowed | :supervisor_preferred`.
    * `urgency` — `:low | :normal | :high | :critical`.
    * `blocking` — boolean.
    * `reversibility` — `:reversible | :irreversible | :partially_reversible`.
    * `audience` — `:creator | :executor`, or `nil` to derive routing from
      `authority`. `:executor` never reaches a creator inbox; `:creator` does at once.
    * `question` — the exact question text.
    * `context` — `%{short_summary, long_context_markdown}`.
    * `options` — list of `%{id, label, description, benefits, drawbacks, risk}`.
    * `recommendation` — `%{option_id, reason}` or `nil`.
    * `consequence_of_delay` — bounded text or `nil`.
    * `artifacts` — list of `%{kind: :path | :url, value: String.t()}`.
    * `media` — typed prompt media (`Aiur.Commands.Media` item maps); empty for
      every text-only Command, so its content hash is unchanged.
    * option `media` — the same typed items per option, omitted when empty for
      the same hash-compatibility reason.
    * `created_at` — canonical acceptance time, stamped by the store.
    * `source_created_at` — optional agent-reported time, provenance only;
      never controls audit order or notification age.
    * `legacy_attention` — optional trusted `%{slug, topic}` provenance for a
      Decision projected from the pre-OCC attention path.
    * `provenance` — optional `Aiur.DecisionProvenance` captured from trusted
      runtime/session context when this Decision version was accepted.
    * `content_hash` — hash of the normalized payload (excludes
      `decision_id`/`version`/`created_at`), used for dedup/idempotency.
    * `decision_status` — `:open | :deferred | :expired | :dismissed | :moot | :decided | :acknowledged | :resolved`.
    * `delivery_status` — transport evidence, independent of decision state.
    * `answer` — the immutable original accepted `Aiur.DecisionAnswer`, or `nil`.
    * `active_action_id` — the original answer action or newest revision action.
    * `revisions` — ordered immutable `Aiur.DecisionRevision` corrections.
    * `revision_result` / `revision_outcomes` — semantic revision results,
      separate from transport and acknowledgement evidence.
    * `revision_follow_ups` — canonical blocking follow-up lifecycle by action.
    * `dispatch_attempts` — ordered correlated queue attempts for every action.
    * `acknowledgement` / `resolution` — current action lifecycle facts;
      `acknowledgements` / `resolutions` preserve them for every action.
  """

  @type authority :: :human_required | :supervisor_allowed | :supervisor_preferred
  @type urgency :: :low | :normal | :high | :critical
  @type reversibility :: :reversible | :irreversible | :partially_reversible
  @type audience :: :creator | :executor

  @type option :: %{
          id: String.t(),
          label: String.t(),
          description: String.t() | nil,
          benefits: String.t() | nil,
          drawbacks: String.t() | nil,
          risk: String.t() | nil
        }

  @type artifact :: %{kind: :path | :url, value: String.t()}
  @type media_item :: Aiur.Commands.Media.item()
  @type legacy_attention :: %{slug: String.t(), topic: String.t()}
  @type decision_status :: :open | :deferred | :expired | :dismissed | :moot | :decided | :acknowledged | :resolved
  @type delivery_status :: :not_dispatched | :pending | :queued | :delivered | :consumed | :failed
  @type revision_result :: :recorded | :dispatched | :no_longer_applicable

  @type dispatch_attempt :: %{
          action_id: String.t(),
          attempt_id: String.t(),
          queue_item_id: pos_integer() | nil,
          run_id: String.t(),
          status: :queued | :delivered | :restored | :consumed | :failed | :unknown,
          attempted_at: DateTime.t(),
          queued_at: DateTime.t() | nil,
          handed_off_at: DateTime.t() | nil,
          delivered_at: DateTime.t() | nil,
          restored_at: DateTime.t() | nil,
          consumed_at: DateTime.t() | nil,
          failed_at: DateTime.t() | nil,
          failure_reason_class: String.t() | nil
        }

  @type revision_outcome :: %{
          result: revision_result(),
          reason_class: String.t() | nil,
          occurred_at: DateTime.t(),
          event_id: pos_integer() | String.t(),
          run_id: String.t()
        }

  @type revision_follow_up :: %{
          action_id: String.t(),
          slug: String.t(),
          question: String.t(),
          required_at: DateTime.t(),
          required_event_id: pos_integer() | String.t(),
          handled_at: DateTime.t() | nil,
          handled_event_id: pos_integer() | String.t() | nil,
          handled_by: Aiur.DecisionAnswer.actor() | nil,
          handled_detail: String.t() | nil
        }

  @type t :: %__MODULE__{
          schema_version: pos_integer(),
          decision_id: String.t(),
          source_id: String.t() | nil,
          version: pos_integer(),
          ticket: %{identifier: String.t(), title: String.t() | nil, url: String.t() | nil},
          source: %{
            agent_id: String.t() | nil,
            session_id: String.t() | nil,
            event_id: String.t() | nil
          },
          kind: String.t() | nil,
          authority: authority(),
          urgency: urgency(),
          blocking: boolean(),
          reversibility: reversibility(),
          audience: audience() | nil,
          question: String.t(),
          context: %{short_summary: String.t() | nil, long_context_markdown: String.t() | nil},
          options: [option()],
          recommendation: %{option_id: String.t(), reason: String.t() | nil} | nil,
          default_applied: %{option_id: String.t(), at: DateTime.t()} | nil,
          consequence_of_delay: String.t() | nil,
          artifacts: [artifact()],
          media: [media_item()],
          created_at: DateTime.t(),
          source_created_at: DateTime.t() | nil,
          legacy_attention: legacy_attention() | nil,
          provenance: Aiur.DecisionProvenance.t() | nil,
          requester: map() | nil,
          origin: atom() | nil,
          native: map() | nil,
          questions: [map()],
          short_label: String.t() | nil,
          tags: [String.t()],
          route_policy: atom() | nil,
          route_state: atom() | nil,
          routed_at: DateTime.t() | nil,
          human_visible_at: DateTime.t() | nil,
          escalations: [map()],
          executor_acknowledged_at: DateTime.t() | nil,
          executor_claim: map() | nil,
          human_needed_at: DateTime.t() | nil,
          requester_notified_at: DateTime.t() | nil,
          content_hash: String.t(),
          decision_status: decision_status(),
          stalled_root_recovered?: boolean(),
          delivery_status: delivery_status(),
          pending_for_session?: boolean(),
          ticket_comment_status: :pending | :published | nil,
          answer: Aiur.DecisionAnswer.t() | nil,
          active_action_id: String.t() | nil,
          revision_sequence: non_neg_integer(),
          revisions: [Aiur.DecisionRevision.t()],
          revision_result: revision_result() | nil,
          revision_outcomes: %{String.t() => revision_outcome()},
          revision_follow_ups: %{String.t() => revision_follow_up()},
          dispatch_attempts: [dispatch_attempt()],
          acknowledgement: map() | nil,
          resolution: map() | nil,
          acknowledgements: %{String.t() => map()},
          resolutions: %{String.t() => map()},
          overrides: [map()]
        }

  @schema_version 1

  @enforce_keys [
    :decision_id,
    :version,
    :ticket,
    :source,
    :authority,
    :urgency,
    :blocking,
    :reversibility,
    :question,
    :context,
    :options,
    :artifacts,
    :created_at,
    :content_hash
  ]
  defstruct @enforce_keys ++
              [
                schema_version: @schema_version,
                source_id: nil,
                audience: nil,
                media: [],
                kind: nil,
                recommendation: nil,
                default_applied: nil,
                consequence_of_delay: nil,
                source_created_at: nil,
                legacy_attention: nil,
                provenance: nil,
                requester: nil,
                origin: nil,
                native: nil,
                questions: [],
                short_label: nil,
                tags: [],
                route_policy: nil,
                route_state: nil,
                routed_at: nil,
                human_visible_at: nil,
                escalations: [],
                executor_acknowledged_at: nil,
                executor_claim: nil,
                human_needed_at: nil,
                requester_notified_at: nil,
                decision_status: :open,
                stalled_root_recovered?: false,
                delivery_status: :not_dispatched,
                pending_for_session?: false,
                ticket_comment_status: nil,
                answer: nil,
                active_action_id: nil,
                revision_sequence: 0,
                revisions: [],
                revision_result: nil,
                revision_outcomes: %{},
                revision_follow_ups: %{},
                dispatch_attempts: [],
                acknowledgement: nil,
                resolution: nil,
                acknowledgements: %{},
                resolutions: %{},
                overrides: []
              ]

  @authorities [:human_required, :supervisor_allowed, :supervisor_preferred]
  @urgencies [:low, :normal, :high, :critical]
  @reversibilities [:reversible, :irreversible, :partially_reversible]
  @audiences [:creator, :executor]

  @doc "Current schema version new Decisions are stamped with."
  @spec schema_version() :: pos_integer()
  def schema_version, do: @schema_version

  @spec authorities() :: [authority()]
  def authorities, do: @authorities

  @spec urgencies() :: [urgency()]
  def urgencies, do: @urgencies

  @spec reversibilities() :: [reversibility()]
  def reversibilities, do: @reversibilities

  @spec audiences() :: [audience()]
  def audiences, do: @audiences

  @doc "Returns the immutable answer for the currently active action."
  @spec active_answer(t()) :: Aiur.DecisionAnswer.t() | nil
  def active_answer(%__MODULE__{revisions: []} = decision), do: decision.answer
  def active_answer(%__MODULE__{revisions: revisions}), do: revisions |> List.last() |> Map.fetch!(:answer)

  @doc "Finds the immutable answer associated with one original or revision action."
  @spec answer_for_action(t(), String.t()) :: Aiur.DecisionAnswer.t() | nil
  def answer_for_action(%__MODULE__{} = decision, action_id) when is_binary(action_id) do
    [decision.answer | Enum.map(decision.revisions, & &1.answer)]
    |> Enum.reject(&is_nil/1)
    |> Enum.find(&(&1.action_id == action_id))
  end

  @doc """
  True once any answer action of this Decision has reached the agent.

  Delivery is provider-confirmed evidence on a dispatch attempt (`delivered_at`
  is set once and never cleared), or an agent acknowledgement or resolution of
  any action. A queued or failed attempt without that evidence is not a
  delivery. Once this is true the recorded answers are immutable for the
  Executor: it can neither moot the Command nor supersede its answer (#2711).
  A handed-off send is not a delivery; see `send_in_flight?/1`.
  """
  @spec delivered?(t()) :: boolean()
  def delivered?(%__MODULE__{decision_status: status}) when status in [:acknowledged, :resolved], do: true

  def delivered?(%__MODULE__{} = decision) do
    not is_nil(decision.requester_notified_at) or map_size(decision.acknowledgements) > 0 or
      Enum.any?(decision.overrides, &(not is_nil(&1.delivered_at))) or
      Enum.any?(decision.dispatch_attempts, &(not is_nil(&1.delivered_at)))
  end

  @doc """
  True while any answer action is in flight: the delivery gate handed it to a
  worker for sending (`handed_off_at`) and no outcome is recorded yet.

  The provider confirmation (`delivered?/1`) arrives only after the send, so a
  withdrawal between the gate and the confirmation would race the send. While
  a send is in flight the Executor cannot moot or supersede the answer (#2711).

  A definite outcome ends the flight. A confirmation makes the answer
  delivered. A failure (`failed_at`) or a restore to the queue (`restored_at`)
  after the handoff means the provider did not take it, so the answer can be
  withdrawn again, or sent again by a retry or by a new worker (#2713). The
  gate records a fresh handoff for each new send.
  """
  @spec send_in_flight?(t()) :: boolean()
  def send_in_flight?(%__MODULE__{} = decision), do: Enum.any?(decision.dispatch_attempts, &attempt_in_flight?/1)

  @doc "True while one dispatch attempt is handed off without a recorded outcome."
  @spec attempt_in_flight?(dispatch_attempt()) :: boolean()
  def attempt_in_flight?(attempt) when is_map(attempt) do
    case Map.get(attempt, :handed_off_at) do
      nil ->
        false

      handed_off_at ->
        is_nil(attempt.delivered_at) and not outcome_after?(attempt.failed_at, handed_off_at) and
          not outcome_after?(attempt.restored_at, handed_off_at)
    end
  end

  defp outcome_after?(nil, _handed_off_at), do: false
  defp outcome_after?(at, handed_off_at), do: DateTime.compare(at, handed_off_at) != :lt

  @doc "Returns only dispatch attempts correlated to the active action."
  @spec active_dispatch_attempts(t()) :: [dispatch_attempt()]
  def active_dispatch_attempts(%__MODULE__{} = decision) do
    Enum.filter(decision.dispatch_attempts, &(&1.action_id == decision.active_action_id))
  end
end
