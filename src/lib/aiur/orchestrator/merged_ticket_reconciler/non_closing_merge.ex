defmodule Aiur.Orchestrator.MergedTicketReconciler.NonClosingMerge do
  @moduledoc false

  alias Aiur.{Issue, RecentMerge, RecentMergeStore}
  alias Aiur.Orchestrator.{MergeClosingEvidence, MergedTicketReconciler, MergeStateWriter, TicketTransition}
  alias Aiur.RecentMerge.ClosingReferences

  @spec reference_only?(Issue.t(), RecentMerge.t(), keyword()) :: boolean()
  def reference_only?(%Issue{identifier: identifier}, %RecentMerge{} = merge, _opts \\ []) do
    identifier in RecentMerge.linked_issue_identifiers(merge) and
      not MergeClosingEvidence.closes?(merge, identifier)
  end

  @spec triage_due?(Issue.t(), RecentMerge.t(), keyword()) :: boolean()
  def triage_due?(issue, merge, opts) do
    reference_only?(issue, merge, opts) and not triage_recorded?(merge, issue, opts)
  end

  @spec record_triage(term(), Issue.t(), RecentMerge.t(), keyword(), function(), function()) :: term()
  def record_triage(state, issue, merge, opts, record, alert) do
    persist = Keyword.get(opts, :mark_reference_merge_reconciled_fun, &RecentMergeStore.mark_ticket_reconciled/2)

    case persist.(merge.id, issue.identifier) do
      :ok -> record.(state, issue, merge)
      {:error, reason} -> alert.(state, issue, merge, reason, opts)
      other -> alert.(state, issue, merge, {:unexpected_store_result, other}, opts)
    end
  end

  @spec target(String.t() | integer(), keyword()) :: {:ok, String.t()} | {:error, term()}
  def target(identifier, opts) do
    case MergedTicketReconciler.merged_ticket_target(identifier, opts) do
      {:ok, "done"} -> {:ok, "todo"}
      result -> result
    end
  end

  @spec write_target(Issue.t(), RecentMerge.t(), term(), keyword(), function()) :: :ok | {:error, term()}
  def write_target(issue, merge, expected, opts, update) do
    comment = Keyword.get(opts, :create_comment_fun, fn id, body -> TicketTransition.write_comment(id, body, writer: :merged_ticket_reconciler) end)

    with :ok <- requeue(issue, merge, expected, opts, update) do
      comment.(issue.identifier, "PR #{merge.number} referencing this ticket merged (#{merge.url}).")
    end
  end

  defp requeue(issue, merge, expected, opts, update) do
    if expected != "Closed" and explicit_reference?(issue.identifier, [merge.summary | merge.commit_messages], merge.repository) and
         (issue.identifier == merge.ticket_id or awaiting_pr?(expected)) do
      case target(issue.identifier, opts) do
        {:ok, target} when target == "todo" or issue.identifier == merge.ticket_id ->
          update.(issue.identifier, target, expected)

        {:ok, _sibling_target} ->
          :ok

        {:error, _} = error ->
          error
      end
    else
      :ok
    end
  end

  @spec explicit_reference?(String.t(), [String.t() | nil], String.t() | nil) :: boolean()
  def explicit_reference?(identifier, texts, repo),
    do: Enum.any?(texts, &(identifier in ClosingReferences.ref_keyword_identifiers(&1, repo)))

  @spec awaiting_pr?(term()) :: boolean()
  def awaiting_pr?(state), do: state in ~w(ci-wait human-review rework merging merge-queued)

  @spec update_issue_state_fun(keyword()) :: function()
  def update_issue_state_fun(opts) do
    Keyword.get(opts, :update_issue_state_fun, fn identifier, target, expected ->
      MergeStateWriter.write_reconciler_transition(identifier, target, expected, opts)
    end)
  end

  defp triage_recorded?(merge, issue, opts) do
    lookup = Keyword.get(opts, :reference_merge_reconciled_fun, &RecentMergeStore.ticket_reconciled?/2)
    lookup.(merge.id, issue.identifier) == true
  rescue
    _error -> true
  catch
    :exit, _reason -> true
  end
end
