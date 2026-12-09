defmodule Aiur.Issue do
  @moduledoc """
  Normalized issue representation used across all tracker backends.
  """

  alias Aiur.TrackerIdentity

  # The normalized tracker record keeps dispatch context alongside issue facts.
  # credo:disable-for-next-line Credo.Check.Warning.StructFieldAmount
  defstruct [
    :id,
    :identifier,
    :tracker_identity,
    :title,
    :description,
    :priority,
    :state,
    :state_labels,
    :lifecycle_status,
    :lifecycle_category,
    :is_blocked,
    :branch_name,
    :url,
    :assignee_id,
    :pr_head_ref,
    :continuation_head_ref,
    :selected_backend,
    :selected_model,
    # The account a headroom dispatch chose for `selected_backend` (#3960), and
    # the scores behind that choice. Both stay nil under other policies.
    :selected_account,
    :dispatch_selection,
    :creator_login,
    # Numeric GitHub id and account type of the issue creator, from the
    # authenticated API response. Identity for allowed-contributor intake is
    # the id, never the login (#2957).
    :creator_id,
    :creator_type,
    # Whether GitHub reports the issue as created through a GitHub App
    # (`performed_via_github_app`). `nil` means unknown, which intake treats
    # as "yes" (fail closed).
    :created_via_app?,
    :dispatch_revision,
    :optimistic_start,
    :expedite_work,
    paused: false,
    # GitHub ingestion resolves this before an issue can reach dispatch. Other
    # tracker backends retain the safe compatibility default.
    dispatch_authorized?: true,
    # Why dispatch is (not) authorized. `:authorized` and `:denied` are
    # verdicts reached from an actual timeline — a verified label applier, or a
    # definitive provenance failure (contradictory labels, missing trigger
    # label, an untrusted latest applier). `:deferred` means authorization could
    # not be checked at all (a transient budget hold, rate limit, or transport
    # failure on the provenance fetch): the ticket is NOT dispatched this cycle
    # (fail-closed) but is deliberately NOT treated as revoked, so the
    # orchestrator never kills a running agent over a 30-second throttle (#2409).
    dispatch_authorization: :authorized,
    dispatch_authorization_actor: nil,
    dispatch_authorization_source: nil,
    dispatch_authorization_reason: nil,
    dispatch_authorization_label_event_id: nil,
    # Explicit operator-held marker (`agent:parked`): dispatch ignores the
    # ticket and comment-driven rework is refused, even when an `agent:*` state
    # label is present. `false` for every tracker backend that lacks the marker.
    parked: false,
    # Owner-valued Executor hold; unlike a paused worker, this uses no slot.
    executor_owner: nil,
    queued: false,
    blocked_by: [],
    sub_issues: nil,
    build_order_role: nil,
    labels: [],
    label_descriptions: %{},
    assigned_to_worker: true,
    created_at: nil,
    closed_at: nil,
    updated_at: nil
  ]

  @type t :: %__MODULE__{
          id: String.t() | nil,
          identifier: String.t() | nil,
          tracker_identity: TrackerIdentity.t() | nil,
          title: String.t() | nil,
          description: String.t() | nil,
          priority: integer() | nil,
          state: String.t() | nil,
          state_labels: [String.t()] | nil,
          lifecycle_status: String.t() | nil,
          lifecycle_category: String.t() | nil,
          is_blocked: boolean() | nil,
          branch_name: String.t() | nil,
          url: String.t() | nil,
          assignee_id: String.t() | nil,
          # Set only for PR-anchored work units (opt-in repo-wide PR watch): the
          # human PR's existing head branch the agent works directly. nil for
          # every legacy tracker-issue unit.
          pr_head_ref: String.t() | nil,
          selected_backend: String.t() | nil,
          # The model half of the selected route. `selected_backend` alone
          # cannot express `openrouter:anthropic/claude-sonnet-5`, so a
          # dispatch that picked a route would have shown as bare `openrouter`
          # and re-resolved some other model at session start.
          selected_model: String.t() | nil,
          selected_account: String.t() | nil,
          dispatch_selection: map() | nil,
          creator_login: String.t() | nil,
          creator_id: pos_integer() | nil,
          creator_type: String.t() | nil,
          created_via_app?: boolean() | nil,
          dispatch_revision: String.t() | nil,
          optimistic_start: Aiur.OptimisticStart.t() | nil,
          expedite_work: String.t() | nil,
          paused: boolean(),
          dispatch_authorized?: boolean(),
          dispatch_authorization: :authorized | :denied | :deferred,
          dispatch_authorization_actor: String.t() | nil,
          dispatch_authorization_source: String.t() | nil,
          dispatch_authorization_reason: term(),
          dispatch_authorization_label_event_id: String.t() | nil,
          parked: boolean(),
          executor_owner: String.t() | nil,
          queued: boolean(),
          sub_issues: [term()] | nil,
          build_order_role: :epic | nil,
          labels: [String.t()],
          label_descriptions: %{optional(String.t()) => String.t()},
          assigned_to_worker: boolean(),
          created_at: DateTime.t() | nil,
          closed_at: DateTime.t() | nil,
          updated_at: DateTime.t() | nil
        }

  @spec label_names(t()) :: [String.t()]
  def label_names(%__MODULE__{labels: labels}) do
    labels
  end

  @doc "Whether this tracker record is an epic or a parent that holds sub-issues."
  @spec epic?(t(), String.t()) :: boolean()
  def epic?(%__MODULE__{build_order_role: :epic}, _configured_label), do: true
  def epic?(%__MODULE__{sub_issues: [_ | _]}, _configured_label), do: true

  def epic?(%__MODULE__{id: id, labels: labels}, configured_label) when is_binary(id) and is_list(labels) do
    Enum.any?(labels, fn label ->
      normalized = String.downcase(String.trim(label))
      normalized == "epic" or String.starts_with?(normalized, "epic:") or normalized == configured_label
    end)
  end

  def epic?(_issue, _configured_label), do: false

  @spec paused?(t()) :: boolean()
  def paused?(%__MODULE__{paused: paused}), do: paused == true
  def paused?(_issue), do: false

  @doc "Returns whether the issue carries the explicit `agent:parked` operator-held marker."
  @spec parked?(t()) :: boolean()
  def parked?(%__MODULE__{parked: parked}), do: parked == true
  def parked?(_issue), do: false

  @spec parked?(t(), map()) :: boolean()
  def parked?(issue, running_entry), do: parked?(issue) or Map.get(running_entry, :operator_parked) == true

  @doc "Returns whether an issue is held from automatic fleet work."
  @spec held?(t()) :: boolean()
  def held?(issue), do: parked?(issue) or not is_nil(executor_owner(issue))

  @spec executor_owner(t()) :: String.t() | nil
  def executor_owner(%__MODULE__{executor_owner: owner}) when is_binary(owner) and owner != "", do: owner
  def executor_owner(_issue), do: nil

  @doc "Returns whether the issue carries the build-queue marker."
  @spec queued?(t()) :: boolean()
  def queued?(%__MODULE__{queued: queued}), do: queued == true
  def queued?(_issue), do: false

  @doc "Returns whether a tracker target names the issue by raw id or canonical identifier."
  @spec identifier_matches?(term(), term(), term()) :: boolean()
  def identifier_matches?(id, identifier, target) do
    id = to_string(id || "")
    identifier = to_string(identifier || "")
    target = to_string(target || "")

    target != "" and
      (target == id or target == identifier or String.ends_with?(identifier, "##{target}"))
  end

  @doc """
  Returns the issue's explicitly joinable or nonjoinable identity. Legacy and
  compatibility records remain absent (`nil`) and must not be used as joins.
  """
  @spec tracker_identity(t() | map() | term()) :: TrackerIdentity.t() | nil
  def tracker_identity(%__MODULE__{tracker_identity: identity}), do: identity
  def tracker_identity(%{tracker_identity: identity}), do: identity
  def tracker_identity(_issue), do: nil
end
