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
  # The CI lookup failed or is being recovered: the result says nothing about the phase.
  @unsettled ~w(required_checks_unavailable ci_cancelled ci_not_observed ci_recovery stale_ci_evidence)a

  @doc "The telemetry event emitted once per compared ticket."
  @spec event() :: [atom()]
  def event, do: @event

  @doc """
  The phase GitHub facts imply for a classified CI poll result, or `nil` when
  the result is not a full observation of the current pull-request head.

  Only results built from the GraphQL batch carry the merge-queue observation
  (`merge_queue_entry`, `auto_merge_request`, `review_decision`). The REST
  fallback and results for a changed or missing head do not, so they derive
  nothing rather than a guess. Every pending result carries a `pending_reason`
  (checks still running, merge queue, draft); only the reasons that mean the
  CI lookup failed or is being recovered skip the result.

  Order matters: an entry in the merge queue (or armed auto-merge on an
  approved head without a conflict) is merging unless CI failed; anything
  that needs the author again (draft, conflict, changes requested, red CI) is
  rework; otherwise pending checks are ci-wait and green checks are
  human-review.
  """
  @spec derive(map()) :: String.t() | nil
  def derive(%{decision: decision, head_sha: head} = result) when decision in [:passed, :failed, :pending] and is_binary(head) do
    cond do
      not Map.has_key?(result, :merge_queue_entry) -> nil
      Map.get(result, :pending_reason) in @unsettled -> nil
      merging?(result) -> "merging"
      needs_author?(result) -> "rework"
      decision == :pending -> "ci-wait"
      true -> "human-review"
    end
  end

  def derive(_result), do: nil

  @doc """
  Compares each result's derived phase with its issue's label state.

  A mismatch is `persistent?` when the previous poll saw the same issue, head,
  label and derived phase. Most mismatches are lag: the same poll then moves
  the label (red CI to rework, a queued head to merging), so the next poll
  agrees. A persistent one survived that poll, and is the disagreement the C3
  read switch would act on. Only the CI lifecycle's own map in `state` changes.
  """
  @spec observe(state, [map()], %{optional(String.t()) => Issue.t()}) :: state when state: var
  def observe(state, results, issues_by_target) do
    previous = previous_mismatches(state)

    mismatches =
      Enum.reduce(results, MapSet.new(), fn result, seen ->
        compare(result, Map.get(issues_by_target, Map.get(result, :target)), previous, seen)
      end)

    remember(state, mismatches)
  end

  defp compare(result, %Issue{state: label} = issue, previous, seen) when label in @phases do
    case derive(result) do
      nil -> seen
      derived -> emit(issue, result, label, derived, previous, seen)
    end
  end

  defp compare(_result, _issue, _previous, seen), do: seen

  defp emit(_issue, _result, label, label, _previous, seen) do
    :telemetry.execute(@event, %{count: 1}, %{label: label, derived: label, match?: true, persistent?: false})
    seen
  end

  defp emit(issue, result, label, derived, previous, seen) do
    key = {issue.id, result.head_sha, label, derived}
    persistent? = MapSet.member?(previous, key)
    :telemetry.execute(@event, %{count: 1}, %{label: label, derived: derived, match?: false, persistent?: persistent?})

    Logger.info("lifecycle phase shadow mismatch issue=#{issue.identifier || issue.id} label=#{label} derived=#{derived} head=#{result.head_sha} persistent=#{persistent?}")

    MapSet.put(seen, key)
  end

  defp previous_mismatches(%{ci_lifecycle: %{} = ci_lifecycle}), do: Map.get(ci_lifecycle, :phase_shadow_mismatches, MapSet.new())
  defp previous_mismatches(_state), do: MapSet.new()

  # Replaced every poll, so a ticket that leaves the poll set drops out. No
  # mismatch leaves no key, so an agreeing poll does not change the state.
  defp remember(%{ci_lifecycle: %{} = ci_lifecycle} = state, mismatches) do
    ci_lifecycle =
      if MapSet.size(mismatches) == 0,
        do: Map.delete(ci_lifecycle, :phase_shadow_mismatches),
        else: Map.put(ci_lifecycle, :phase_shadow_mismatches, mismatches)

    %{state | ci_lifecycle: ci_lifecycle}
  end

  defp remember(state, _mismatches), do: state

  # The poller reports an approved, queued head as `:pending` (`:merge_queue`)
  # and a queue failure as `:failed`; a failure is rework, not merging.
  defp merging?(%{decision: :failed}), do: false
  defp merging?(%{merge_queue_entry: %{}}), do: true
  defp merging?(%{auto_merge_request: %{}, review_decision: "APPROVED", mergeable: mergeable}), do: mergeable != "CONFLICTING"
  defp merging?(_result), do: false

  defp needs_author?(result) do
    Map.get(result, :draft?) == true or Map.get(result, :mergeable) == "CONFLICTING" or
      Map.get(result, :review_decision) == "CHANGES_REQUESTED" or Map.get(result, :decision) == :failed
  end
end
