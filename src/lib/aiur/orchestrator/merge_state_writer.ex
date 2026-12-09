defmodule Aiur.Orchestrator.MergeStateWriter do
  @moduledoc false

  alias Aiur.GitHub.{Config, Labels, StatePolicy}
  alias Aiur.Issue
  alias Aiur.Orchestrator.MergedTicketReconciler.{NonClosingMerge, OutcomeGate}
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.Tracker

  @spec write_if_current(String.t(), String.t()) :: :ok | :skipped | {:error, term()}
  @spec write_if_current(String.t(), String.t(), keyword()) :: :ok | :skipped | {:error, term()}
  def write_if_current(identifier, target, opts \\ []) do
    fetch_issue_states_fun = Keyword.get(opts, :fetch_issue_states_fun, &Tracker.fetch_issue_states_by_ids/1)

    case fetch_issue_states_fun.([to_string(identifier)]) do
      {:ok, [%Issue{} = issue]} ->
        write_fetched_issue(identifier, target, issue, opts)

      {:ok, _} ->
        {:error, :merge_issue_state_unavailable}

      {:error, reason} ->
        {:error, reason}
    end
  end

  defp write_fetched_issue(identifier, target, issue, opts) do
    foreign? = Keyword.get(opts, :foreign_state_label_fun, &Tracker.foreign_state_label?/1)
    tracker = Keyword.get(opts, :tracker, Tracker)

    cond do
      foreign?.(issue.labels || []) -> :skipped
      opts[:cross_branch_reference] == true and not NonClosingMerge.awaiting_pr?(issue.state) -> :skipped
      is_binary(issue.state) -> write_live_target(identifier, target, issue, tracker, opts)
      true -> {:error, :merge_issue_state_unavailable}
    end
  end

  defp write_live_target(identifier, target, issue, tracker, opts) do
    if target == "done" and "epic" in (issue.labels || []) do
      case OutcomeGate.epic_target(issue, opts) do
        {:ok, "done"} -> write_merge_state(identifier, target, issue.state, tracker)
        {:ok, {:outcome_gate, "human-review"}} -> :skipped
        {:error, _} = error -> error
      end
    else
      write_merge_state(identifier, target, issue.state, tracker)
    end
  end

  defp write_merge_state(identifier, target, state, tracker) do
    prefix = Config.label_prefix()
    terminal? = StatePolicy.terminal_state_name?(target)

    TicketTransition.write_state(identifier, target,
      writer: :comment_wake,
      write_caller: :merge_reconciliation,
      expected_state: state,
      refuse_labels: if(terminal?, do: [], else: operator_hold_labels()),
      clear_terminal_state_overrides: terminal?,
      clear_terminal_state_labels: merge_labels_to_clear(prefix, target),
      tracker: tracker
    )
  end

  @doc false
  @spec foreign_issue?(Issue.t()) :: boolean()
  def foreign_issue?(%Issue{} = issue) do
    Aiur.Instance.foreign?(issue, issue.labels) or Tracker.foreign_state_label?(issue.labels || [])
  end

  @doc false
  @spec write_reconciler_transition(String.t(), String.t(), term(), keyword()) ::
          :ok | {:error, term()}
  def write_reconciler_transition(identifier, target, expected_state, opts) do
    prefix = Config.label_prefix()
    terminal? = StatePolicy.terminal_state_name?(target)

    TicketTransition.write_state(identifier, target,
      writer: :merged_ticket_reconciler,
      write_caller: :merge_reconciliation,
      expected_state: expected_state,
      refuse_labels: if(terminal?, do: [], else: operator_hold_labels()),
      clear_terminal_state_overrides: terminal?,
      clear_terminal_state_labels: merge_labels_to_clear(prefix, target),
      tracker: Keyword.get(opts, :tracker, Tracker)
    )
  end

  defp merge_labels_to_clear(prefix, "done") do
    (Labels.state_labels(prefix) -- [StatePolicy.state_label(prefix, "done")]) ++
      Labels.reason_modifier_labels(prefix) ++ ["#{prefix}:queued", "#{prefix}:rate-limit-fallback", "#{prefix}:body-fix"]
  end

  defp merge_labels_to_clear(_prefix, _target), do: []

  @doc false
  @spec operator_hold_labels() :: [String.t()]
  def operator_hold_labels do
    prefix = Config.label_prefix()
    ["needs-triage", "human:todo", "#{prefix}:paused", "#{prefix}:parked"]
  end
end
