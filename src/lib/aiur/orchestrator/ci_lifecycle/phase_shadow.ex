defmodule Aiur.Orchestrator.CiLifecycle.PhaseShadow do
  @moduledoc """
  Derives a ticket's pull-request phase from GitHub facts and compares it with
  its `agent:*` state label, without acting on the result (#8626, step C1).

  The lifecycle is moving to one Beads `status:*` label per issue. The phases
  inside "a pull request exists" (`ci-wait`, `human-review`, `merging`,
  `rework`) then come from the pull request itself, not from a label. Before any
  reader depends on that, this module counts how often the derived phase and
  the label disagree on real tickets. It only logs and emits telemetry.
  """

  require Logger

  alias Aiur.Issue

  @phases ~w(ci-wait human-review merging rework)
  @event [:aiur, :lifecycle_phase, :shadow]

  @doc "The telemetry event emitted once per compared ticket."
  @spec event() :: [atom()]
  def event, do: @event

  @doc """
  The phase GitHub facts imply for a classified CI poll result, or `nil` when
  the result is not a full observation of the current pull-request head.

  Only results built from the GraphQL batch carry the merge-queue observation
  (`merge_queue_entry`, `auto_merge_request`, `review_decision`). The REST
  fallback and results for a changed or missing head do not, so they derive
  nothing rather than a guess. `pending_reason` is not a skip signal: every
  pending result carries one (checks still running, merge queue, draft).

  Order matters: an entry in the merge queue (or armed auto-merge on an
  approved head) is merging unless CI failed; anything
  that needs the author again (draft, conflict, changes requested, red CI) is
  rework; otherwise pending checks are ci-wait and green checks are
  human-review.
  """
  @spec derive(map()) :: String.t() | nil
  def derive(%{decision: decision, head_sha: head} = result) when decision in [:passed, :failed, :pending] and is_binary(head) do
    cond do
      not Map.has_key?(result, :merge_queue_entry) -> nil
      merging?(result) -> "merging"
      needs_author?(result) -> "rework"
      decision == :pending -> "ci-wait"
      true -> "human-review"
    end
  end

  def derive(_result), do: nil

  @doc "Compares each result's derived phase with its issue's label state. Always returns `state`."
  @spec observe(state, [map()], %{optional(String.t()) => Issue.t()}) :: state when state: var
  def observe(state, results, issues_by_target) do
    Enum.each(results, fn result -> compare(result, Map.get(issues_by_target, Map.get(result, :target))) end)
    state
  end

  defp compare(result, %Issue{state: label} = issue) when label in @phases do
    case derive(result) do
      nil -> :ok
      derived -> emit(issue, label, derived)
    end
  end

  defp compare(_result, _issue), do: :ok

  defp emit(issue, label, derived) do
    match? = label == derived
    :telemetry.execute(@event, %{count: 1}, %{label: label, derived: derived, match?: match?})

    unless match? do
      Logger.info("lifecycle phase shadow mismatch issue=#{issue.identifier || issue.id} label=#{label} derived=#{derived}")
    end
  end

  # The poller reports an approved, queued head as `:pending` (`:merge_queue`)
  # and a queue failure as `:failed`; a failure is rework, not merging.
  defp merging?(%{decision: :failed}), do: false
  defp merging?(%{merge_queue_entry: %{}}), do: true
  defp merging?(%{auto_merge_request: %{}, review_decision: "APPROVED"}), do: true
  defp merging?(_result), do: false

  defp needs_author?(result) do
    Map.get(result, :draft?) == true or Map.get(result, :mergeable) == "CONFLICTING" or
      Map.get(result, :review_decision) == "CHANGES_REQUESTED" or Map.get(result, :decision) == :failed
  end
end
