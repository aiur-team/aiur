defmodule Aiur.Orchestrator.MergedTicketReconciler.OutcomeGate do
  @moduledoc "Owns merge handoff and closed-ticket repair because both share outcome and epic gate targets."

  alias Aiur.Commands.OutcomeGate
  alias Aiur.Orchestrator.CommentWake
  alias Aiur.Orchestrator.{Lifecycle, MergeStateWriter, Reconciler, TrackerTasks}
  alias Aiur.Orchestrator.MergedTicketReconciler.ClosedRepair

  @spec hold_open(map(), map(), map(), keyword(), list(), function()) :: {map(), list()}
  def hold_open(state, issue, merge, opts, retained, failed_fun) do
    update =
      Keyword.get(opts, :update_issue_state_fun, fn identifier, target, expected ->
        MergeStateWriter.write_reconciler_transition(identifier, target, expected, opts)
      end)

    case update.(issue.identifier, "human-review", expected_state(issue)) do
      :ok -> {state, [issue | retained]}
      {:error, reason} -> {failed_fun.(state, issue, merge, reason, opts), [issue | retained]}
    end
  end

  @spec reconcile_closed(map(), [map()], [map()], DateTime.t(), keyword(), map()) :: map()
  def reconcile_closed(state, issues, merges, now, opts, callbacks) do
    opts = Keyword.put_new(opts, :repair_outcome_gate_issue_fun, &closed_gate_required?/1)

    target_fun = fn issue, opts ->
      target_for_issue(
        issue,
        opts,
        &ClosedRepair.needs_terminal_label_repair?/1,
        callbacks.merged_ticket_target
      )
    end

    ClosedRepair.reconcile(state, issues, merges, now, opts, callbacks.record, fn state, issue, merge, opts ->
      repair_closed_issue(state, issue, merge, opts, target_fun, callbacks)
    end)
  end

  @spec start_handoff(map(), map(), map(), keyword(), function()) :: map()
  def start_handoff(state, issue, merge, opts, failed_fun) do
    input = Reconciler.issue_input(state, issue.id)

    update =
      Keyword.get(opts, :update_issue_state_fun, fn identifier, target, expected ->
        MergeStateWriter.write_reconciler_transition(identifier, target, expected, opts)
      end)

    TrackerTasks.run(
      state,
      {:merged_reconcile, issue.id},
      fn -> update.(issue.identifier, "human-review", expected_state(issue)) end,
      &apply_handoff_result(&1, &2, input, issue, merge, opts, failed_fun)
    )
  end

  defp apply_handoff_result(current, result, input, issue, merge, opts, failed_fun) do
    if Reconciler.issue_input(current, issue.id) == input do
      handoff_result(current, result, issue, merge, opts, failed_fun)
    else
      Lifecycle.wake_tick(current)
    end
  end

  defp handoff_result(current, :ok, _issue, _merge, _opts, _failed_fun), do: current

  defp handoff_result(current, {:error, reason}, issue, merge, opts, failed_fun),
    do: failed_fun.(current, issue, merge, reason, opts)

  defp repair_closed_issue(state, issue, merge, opts, target_fun, callbacks) do
    input = Reconciler.issue_input(state, issue.id)

    TrackerTasks.run(
      state,
      {:merged_closed_repair, merge.ticket_id},
      fn -> target_fun.(issue, opts) end,
      fn current, target ->
        cond do
          MapSet.member?(current.merged_ticket_reconciliations, {merge.ticket_id, merge.id}) -> current
          Reconciler.issue_input(current, issue.id) != input -> Lifecycle.wake_tick(current)
          true -> apply_closed_target(current, issue, merge, opts, target, callbacks)
        end
      end
    )
  end

  defp apply_closed_target(state, issue, merge, opts, target_result, callbacks) do
    update =
      Keyword.get(opts, :update_issue_state_fun, fn identifier, target, expected ->
        MergeStateWriter.write_reconciler_transition(identifier, target, expected, opts)
      end)

    case target_result do
      {:ok, {:outcome_gate, "human-review"}} ->
        update_closed_issue(state, issue, merge, opts, update, "human-review", callbacks.failed)

      {:ok, target} when is_binary(target) ->
        stale_labels? = issue.state_labels not in [nil, []] and ClosedRepair.needs_terminal_label_repair?(issue)
        expected = if stale_labels?, do: issue.state, else: :none

        case update.(issue.identifier, target, expected) do
          :ok when target == "done" ->
            state =
              CommentWake.mark_pr_merged_issue_done(
                state,
                issue.identifier,
                opts
                |> Keyword.merge(
                  target_state: "done",
                  completed_issue: issue,
                  recent_merge: merge,
                  pr_number: merge.number,
                  update_issue_state_fun: fn _, _ -> :ok end,
                  merger_allowed_fun: fn _ -> true end
                )
              )

            callbacks.reconciled.(issue, merge, 0, 0, opts)
            callbacks.record.(state, issue, merge)

          :ok ->
            state

          {:error, reason} ->
            callbacks.failed.(state, issue, merge, reason, opts)
        end

      {:error, reason} ->
        callbacks.failed.(state, issue, merge, reason, opts)
    end
  end

  @spec target_for_issue(map(), keyword(), function(), function()) ::
          {:ok, term()} | {:error, term()}
  def target_for_issue(issue, opts, closed_without_state_label_fun, merged_ticket_target_fun) do
    case target(issue, opts) do
      {:ok, {:outcome_gate, "human-review"} = held} ->
        {:ok, held}

      {:error, _reason} = error ->
        error

      {:ok, "done"} ->
        if closed_without_state_label_fun.(issue),
          do: {:ok, "done"},
          else: merged_ticket_target_fun.(issue.identifier, opts)
    end
  end

  @spec closed_gate_required?(map()) :: boolean()
  def closed_gate_required?(issue) do
    "epic" in (issue.labels || [])
  end

  defp update_closed_issue(state, issue, merge, opts, update, target, failed_fun) do
    case update.(issue.identifier, target, :none) do
      :ok -> state
      {:error, reason} -> failed_fun.(state, issue, merge, reason, opts)
    end
  end

  defp target(issue, opts) do
    labels = issue.labels || []

    if "epic" in labels,
      do: epic_target(issue, opts),
      else: {:ok, OutcomeGate.merge_target(labels, issue.identifier, [], [])}
  end

  @doc false
  @spec epic_target(map(), keyword()) :: {:ok, String.t() | {:outcome_gate, String.t()}} | {:error, term()}
  def epic_target(issue, opts) do
    fetch =
      Keyword.get(opts, :related_issue_fetcher, fn ids ->
        Aiur.Tracker.fetch_issue_states_by_ids_conditional(ids, %{})
      end)

    with {:ok, %{children: children, followups: followups}} <-
           OutcomeGate.related_issue_ids(issue.description),
         ids = Enum.uniq(children ++ followups),
         {:ok, related, _cache} <- fetch.(ids),
         true <- is_list(related),
         true <-
           Enum.all?(ids, &Enum.any?(related, fn item -> to_string(item.identifier) == &1 end)) do
      {child_rows, followup_rows} =
        Enum.split_with(related, &(to_string(&1.identifier) in children))

      if OutcomeGate.related_work_complete?(rows(child_rows), rows(followup_rows)),
        do: {:ok, "done"},
        else: {:ok, {:outcome_gate, "human-review"}}
    else
      {:error, reason} -> {:error, {:epic_outcome_evidence_unavailable, reason}}
      _other -> {:error, :epic_outcome_evidence_unavailable}
    end
  rescue
    _error -> {:error, :epic_outcome_evidence_unavailable}
  catch
    :exit, _reason -> {:error, :epic_outcome_evidence_unavailable}
  end

  defp rows(issues) do
    Enum.map(issues, fn issue ->
      labels = issue.labels || []
      %{state: related_issue_state(issue), triaged?: not Enum.any?(labels, &triage_label?/1)}
    end)
  end

  defp related_issue_state(%{state: "cancelled", closed_at: %DateTime{}}), do: "Closed"
  defp related_issue_state(%{state: state}), do: state

  defp triage_label?(label) when is_binary(label) do
    String.downcase(label) == "needs-triage"
  end

  defp triage_label?(_label), do: false

  defp expected_state(%{state: state, state_labels: labels}) when labels in [nil, []],
    do: state || :none

  defp expected_state(_issue), do: :none
end
