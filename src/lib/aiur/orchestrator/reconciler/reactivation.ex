defmodule Aiur.Orchestrator.Reconciler.Reactivation do
  @moduledoc false

  require Logger

  alias Aiur.Config
  alias Aiur.GitHub.Tracker, as: GitHubTracker
  alias Aiur.Issue
  alias Aiur.Orchestrator.{CiLifecycle, DispatchCandidates, DispatchPolicy, Parking, PauseResume, State, TicketTransition}
  alias Aiur.Orchestrator.Reconciler.BeforeRunRetry

  @spec maybe_reactivate_or_refresh(State.t(), Issue.t()) :: State.t()
  def maybe_reactivate_or_refresh(%State{} = state, %Issue{} = issue) do
    case Map.get(state.running, issue.id) do
      %{control: %{status: :paused}, paused_reason: pause_reason} = running_entry
      when pause_reason not in [:before_run_failure, :ci_wait, :label_override] ->
        refresh_running_entry_issue(state, issue, running_entry)

      %{completed_provenance: true} = running_entry ->
        maybe_replace_completed_runner(state, running_entry, issue)

      %{control: %{status: :completed}} = running_entry ->
        maybe_replace_completed_runner(state, running_entry, issue)

      %{control: %{status: :deactivated}} = running_entry ->
        Parking.reconcile_deactivated(state, running_entry, issue, &refresh_running_entry_issue/3, &reactivate_deactivated_issue/3)

      %{control: %{status: :paused}, paused_reason: :before_run_failure} = running_entry ->
        BeforeRunRetry.resume(state, running_entry, issue)

      %{control: %{status: :paused}, paused_reason: pause_reason} = running_entry
      when pause_reason in [:ci_wait, :label_override] ->
        resume_reactivated_issue(state, running_entry, issue, pause_reason)

      _ ->
        refresh_running_issue_state(state, issue)
    end
  end

  defp maybe_replace_completed_runner(state, running_entry, issue) do
    if completed_replacement_deferred?(state, issue) do
      Logger.info("Deferring completed runner replacement for ready higher-priority work: #{State.issue_context(issue)}")
      state
    else
      PauseResume.replace_completed_issue(state, running_entry, issue)
    end
  end

  @doc false
  @spec completed_replacement_deferred?(State.t(), Issue.t()) :: boolean()
  def completed_replacement_deferred?(state, issue) do
    ready =
      state.last_polled_issues
      |> Map.values()
      |> Enum.reject(&(&1.id == issue.id))
      |> Enum.flat_map(&replacement_dispatch_candidate/1)
      |> Enum.filter(&(DispatchPolicy.dispatch_decision(&1, state) == :dispatch))

    case ready do
      [] ->
        false

      candidates ->
        ordered = DispatchCandidates.order([issue | candidates], DispatchPolicy.terminal_state_set(), candidates)
        match?([%Issue{id: id} | _] when id != issue.id, ordered)
    end
  end

  defp replacement_dispatch_candidate(%Issue{} = issue) do
    if Config.tracker_kind() == "github" do
      case GitHubTracker.cached_blocked_by(%{issue | blocked_by: []}) do
        {:ok, %Issue{} = hydrated} -> [hydrated]
        {:error, _cache_miss_or_stale} -> []
      end
    else
      [issue]
    end
  end

  defp reactivate_deactivated_issue(state, running_entry, issue) do
    new_entry = Map.put(running_entry, :issue, issue)
    state = %{state | running: Map.put(state.running, issue.id, new_entry)}
    {_result, next_state} = TicketTransition.apply_effect(state, {:reactivate, new_entry})
    next_state
  end

  defp resume_reactivated_issue(state, running_entry, issue, pause_reason) do
    new_entry = Map.put(running_entry, :issue, issue)
    state = %{state | running: Map.put(state.running, issue.id, new_entry)}

    state =
      if pause_reason == :ci_wait,
        do: CiLifecycle.cancel_ci_wait_rewake(state, issue.id),
        else: state

    case TicketTransition.apply_effect(state, {:resume_paused, new_entry, false}) do
      {{:ok, :resumed}, next_state} ->
        next_state

      {{:error, reason}, next_state} ->
        Logger.info("Paused issue resume deferred: #{State.issue_context(issue)} reason=#{inspect(reason)}")

        next_state
    end
  end

  @spec refresh_running_issue_state(State.t(), Issue.t()) :: State.t()
  def refresh_running_issue_state(%State{} = state, %Issue{} = issue) do
    case Map.get(state.running, issue.id) do
      %{issue: _} = running_entry ->
        %{state | running: Map.put(state.running, issue.id, %{running_entry | issue: issue})}

      _ ->
        state
    end
  end

  @spec refresh_running_entry_issue(State.t(), Issue.t(), map()) :: State.t()
  def refresh_running_entry_issue(%State{} = state, %Issue{} = issue, running_entry)
      when is_map(running_entry) do
    %{state | running: Map.put(state.running, issue.id, Map.put(running_entry, :issue, issue))}
  end
end
