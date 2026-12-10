defmodule Aiur.Orchestrator.MergedTicketReconciler.EvidenceRefresh do
  @moduledoc false

  alias Aiur.Orchestrator.{MergeClosingEvidence, State, TrackerTasks}
  alias Aiur.RecentMerge

  @max_reads_per_poll 5
  @retry_seconds 300
  @merge_window_seconds 24 * 60 * 60

  @spec refresh(State.t(), [RecentMerge.t()], [Aiur.Issue.t()], DateTime.t(), keyword()) ::
          {State.t(), [RecentMerge.t()]}
  def refresh(state, merges, issues, now, opts) do
    issue_ids = MapSet.new(issues, & &1.identifier)
    recent_ids = for %RecentMerge{id: id} <- merges, do: id
    state = %{state | merged_ticket_evidence: Map.take(state.merged_ticket_evidence, recent_ids)}

    state =
      merges
      |> Enum.filter(&lookup_due?(state, &1, issue_ids, now))
      |> Enum.take(@max_reads_per_poll)
      |> Enum.reduce(state, &start_lookup(&2, &1, now, opts))

    {state, Enum.map(merges, &apply_evidence(&1, state.merged_ticket_evidence))}
  end

  defp lookup_due?(state, %RecentMerge{ticket_id: id, merged_at: %DateTime{} = at} = merge, issue_ids, now) when is_binary(id) do
    DateTime.diff(now, at, :second) <= @merge_window_seconds and
      (MapSet.member?(issue_ids, id) or is_binary(merge.merged_by)) and
      not MapSet.member?(state.merged_ticket_reconciliations, {id, merge.id}) and
      MergeClosingEvidence.lookup_needed?(id, merge.summary, merge.repository) and
      not TrackerTasks.running?(state, {:merge_closing_evidence, merge.id}) and
      due?(Map.get(state.merged_ticket_evidence, merge.id), now)
  end

  defp lookup_due?(_state, _merge, _issue_ids, _now), do: false

  defp due?(nil, _now), do: true
  defp due?({_retry_at, {:ok, _body, _closing_ids}}, _now), do: false
  defp due?({retry_at, _result}, now), do: DateTime.compare(now, retry_at) != :lt

  defp start_lookup(state, merge, now, opts) do
    TrackerTasks.run(
      state,
      {:merge_closing_evidence, merge.id},
      fn -> MergeClosingEvidence.fetch(merge.repository, merge.number, opts) end,
      fn current, result ->
        %{current | merged_ticket_evidence: Map.put(current.merged_ticket_evidence, merge.id, {DateTime.add(now, @retry_seconds, :second), result})}
      end
    )
  end

  defp apply_evidence(%RecentMerge{ticket_id: id} = merge, evidence) when is_binary(id) do
    case Map.get(evidence, merge.id) do
      {_retry_at, {:ok, body, closing_ids}} ->
        if MergeClosingEvidence.lookup_needed?(id, merge.summary, merge.repository) do
          %{merge | summary: body || merge.summary, closing_issue_ids: closing_ids}
        else
          merge
        end

      _unavailable ->
        merge
    end
  end

  defp apply_evidence(merge, _evidence), do: merge
end
