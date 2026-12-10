defmodule Aiur.Orchestrator.MergedTicketReconciler.ClosedRepair do
  @moduledoc false

  alias Aiur.GitHub.StatePolicy
  alias Aiur.{Issue, RecentMerge}
  alias Aiur.Orchestrator.CommentWake
  alias Aiur.Orchestrator.{MergeClosingEvidence, MergeStateWriter, State, TrackerTasks}

  @max_repairs_per_poll 5
  @stale_merge_after_seconds 24 * 60 * 60

  @spec reconcile(State.t(), [Issue.t()], [RecentMerge.t()], DateTime.t(), keyword(), function(), function()) :: State.t()
  def reconcile(state, issues, merges, now, opts, record_fun, repair_fun) do
    open_ids = MapSet.new(issues, & &1.identifier)
    retry_due? = Keyword.fetch!(opts, :hold_retry_due_fun)

    merges
    |> Enum.filter(&(recent_attributed_merge?(&1, now) and MergeClosingEvidence.closes?(&1, &1.ticket_id) and retry_due?.(&1.ticket_id)))
    |> Enum.reject(&(MapSet.member?(open_ids, &1.ticket_id) or checked?(state, &1) or TrackerTasks.running?(state, {:merged_closed_repair, &1.ticket_id})))
    |> Enum.uniq_by(& &1.ticket_id)
    |> Enum.take(@max_repairs_per_poll)
    |> Enum.reduce(state, &start_repair(&2, &1, opts, record_fun, repair_fun))
  end

  defp start_repair(state, merge, opts, record_fun, repair_fun) do
    id = merge.ticket_id
    fetch_fun = Keyword.get(opts, :fetch_issue_states_fun, &Aiur.Tracker.fetch_issue_states_by_ids_conditional/2)
    cache = Map.take(state.merged_ticket_issue_cache, [id])

    TrackerTasks.run(state, {:merged_closed_repair, id}, fn -> fetch_fun.([id], cache) end, fn current, result ->
      apply_result(current, merge, result, opts, record_fun, repair_fun)
    end)
  end

  defp apply_result(state, merge, {:ok, [issue], cache}, opts, record_fun, repair_fun) do
    state = cache_result(state, merge.ticket_id, cache)

    cond do
      checked?(state, merge) ->
        state

      not closed?(issue) or MergeStateWriter.foreign_issue?(issue) ->
        state

      Keyword.get(opts, :repair_outcome_gate_issue_fun, fn _issue -> false end).(issue) ->
        repair_fun.(state, issue, merge, opts)

      needs_terminal_label_repair?(issue) ->
        repair_fun.(state, issue, merge, opts)

      "done" in Enum.map(issue.state_labels || [], &(String.split(&1, ":") |> List.last())) ->
        state
        |> CommentWake.mark_pr_merged_issue_done(
          issue.identifier,
          opts
          |> Keyword.merge(target_state: "done", completed_issue: issue, recent_merge: merge, pr_number: merge.number, update_issue_state_fun: fn _, _ -> :ok end, merger_allowed_fun: fn _ -> true end)
        )
        |> record_fun.(issue, merge)

      true ->
        record_fun.(state, issue, merge)
    end
  end

  defp apply_result(state, merge, {:error, _reason, cache}, _opts, _record_fun, _repair_fun),
    do: cache_result(state, merge.ticket_id, cache)

  defp apply_result(state, _merge, _result, _opts, _record_fun, _repair_fun), do: state

  defp cache_result(state, _id, nil), do: state
  defp cache_result(state, id, cache), do: %{state | merged_ticket_issue_cache: Map.merge(state.merged_ticket_issue_cache, Map.take(cache, [id]))}

  @spec needs_terminal_label_repair?(Issue.t()) :: boolean()
  def needs_terminal_label_repair?(%Issue{state_labels: labels}) do
    states = Enum.map(labels || [], &(&1 |> String.split(":") |> List.last() |> StatePolicy.normalize_state()))
    states != ["done"] and not Enum.any?(states -- ["done"], &StatePolicy.terminal_state_name?/1)
  end

  @retry_seconds 60
  @spec retry_at(term(), DateTime.t(), pos_integer()) :: DateTime.t() | nil
  def retry_at({:operator_hold, _label}, now, seconds), do: DateTime.add(now, seconds, :second)
  def retry_at({:state_label_verification_failed, reason}, now, seconds), do: retry_at(reason, now, seconds)

  def retry_at({:github, :local_hold, %{hold: hold}}, now, seconds),
    do: retry_at({:aiur, :locally_held, hold}, now, seconds)

  def retry_at({:aiur, :locally_held, %{reset_at: %DateTime{} = reset_at}}, now, _seconds),
    do: later_than_backoff(reset_at, now)

  def retry_at({:github, :rate_limited, %{retry_after: seconds}}, now, _seconds) when is_integer(seconds),
    do: DateTime.add(now, max(seconds, @retry_seconds), :second)

  def retry_at({:github, :rate_limited, %{reset_at: reset}}, now, _seconds) when is_binary(reset) do
    case DateTime.from_iso8601(reset) do
      {:ok, reset_at, _offset} -> later_than_backoff(reset_at, now)
      _invalid -> DateTime.add(now, @retry_seconds, :second)
    end
  end

  def retry_at({:github, kind, _detail}, now, _seconds) when kind in [:local_hold, :rate_limited],
    do: DateTime.add(now, @retry_seconds, :second)

  def retry_at({:aiur, :locally_held, _hold}, now, _seconds), do: DateTime.add(now, @retry_seconds, :second)
  def retry_at(_reason, _now, _seconds), do: nil

  defp later_than_backoff(reset_at, now) do
    backoff_at = DateTime.add(now, @retry_seconds, :second)
    if DateTime.compare(reset_at, backoff_at) == :gt, do: reset_at, else: backoff_at
  end

  defp closed?(%Issue{state: state}), do: String.downcase(to_string(state || "")) == "closed"

  defp checked?(%State{} = state, %RecentMerge{ticket_id: id, id: merge_id}),
    do: MapSet.member?(state.merged_ticket_reconciliations, {id, merge_id})

  defp recent_attributed_merge?(%RecentMerge{ticket_id: id, merged_by: actor, merged_at: %DateTime{} = at}, now)
       when is_binary(id) and is_binary(actor) and actor != "" do
    DateTime.diff(now, at, :second) <= @stale_merge_after_seconds
  end

  defp recent_attributed_merge?(_, _), do: false
end
