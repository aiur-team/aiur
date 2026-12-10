defmodule Aiur.Orchestrator.StartupClaimReconciler.Observation do
  @moduledoc false

  alias Aiur.{Issue, Tracker}
  alias Aiur.Orchestrator.{CiLifecycle, DispatchPolicy, HoldDecline, State, TrackerTasks}
  alias Aiur.Workspace.Ownership

  @grace_ms 60_000

  @doc "Projects durable waits without writing a second tracker label that could outlive them."
  @spec project_declared_waits(State.t(), [Issue.t()], keyword()) :: {[Issue.t()], MapSet.t()}
  def project_declared_waits(state, issues, opts) do
    Enum.map_reduce(issues, MapSet.new(), fn issue, held ->
      case declared_wait(state, issue, opts) do
        %Issue{} = waiting ->
          {%{waiting | lifecycle_status: "deferred", lifecycle_category: "frozen"}, MapSet.put(held, issue.id)}

        nil ->
          {issue, held}
      end
    end)
  end

  defp declared_wait(state, %Issue{} = issue, opts) do
    if DispatchPolicy.state_slug(issue.state) in ~w(in-progress todo rework) do
      if known_command_hold?(state, issue), do: issue, else: dependency_hold(issue, opts)
    end
  end

  defp known_command_hold?(state, issue) do
    match?(%MapSet{}, state.blocked_ticket_ids) and DispatchPolicy.blocked_on_decision?(issue, state.blocked_ticket_ids)
  end

  defp dependency_hold(issue, opts) do
    terminal_states = DispatchPolicy.terminal_state_set()

    if DispatchPolicy.issue_held_by_dependency?(issue, terminal_states) do
      issue
    else
      read = Keyword.get(opts, :cached_blocked_by_fun, &Tracker.cached_blocked_by/1)

      with {:ok, %Issue{} = hydrated} <- read.(issue),
           true <- DispatchPolicy.issue_held_by_dependency?(hydrated, terminal_states) do
        hydrated
      else
        _unconfirmed -> nil
      end
    end
  end

  @spec observe(State.t(), [Issue.t()], keyword()) :: State.t()
  def observe(state, issues, opts) do
    now = Keyword.get(opts, :now_ms, System.monotonic_time(:millisecond))
    held = Keyword.get(opts, :declared_wait_ids, MapSet.new())

    since =
      Map.new(
        Enum.filter(issues, &(not MapSet.member?(held, &1.id) and orphan?(state, &1, opts))),
        &{&1.identifier, Map.get(state.orphaned_claim_since, &1.identifier, now)}
      )

    %{state | orphaned_claim_since: since}
  end

  @spec expired?(State.t(), Issue.t(), keyword()) :: boolean()
  def expired?(state, issue, opts) do
    now = Keyword.get(opts, :now_ms, System.monotonic_time(:millisecond))

    now - Map.fetch!(state.orphaned_claim_since, issue.identifier) >=
      Keyword.get(opts, :grace_ms, @grace_ms)
  end

  @spec dispatch_candidates(State.t(), [Issue.t()]) :: [Issue.t()]
  def dispatch_candidates(state, issues) do
    Enum.reject(
      issues,
      &((DispatchPolicy.state_slug(&1.state) == "ci-wait" and approved_green_unarmed?(state, &1)) or
          (DispatchPolicy.state_slug(&1.state) == "in-progress" and Map.has_key?(state.orphaned_claim_since, &1.identifier)))
    )
  end

  defp approved_green_unarmed?(state, issue) do
    case get_in(state.ci_lifecycle, [:poll_cache, CiLifecycle.ci_target_for_issue(issue)]) do
      %{decision: :passed, review_decision: "APPROVED", head_sha: head, auto_merge_request: nil, merge_queue_entry: nil}
      when is_binary(head) ->
        true

      _ ->
        false
    end
  end

  defp orphan?(state, issue, opts) do
    DispatchPolicy.state_slug(issue.state) == "in-progress" and is_binary(issue.identifier) and
      not Issue.paused?(issue) and not Issue.held?(issue) and
      not orchestrator_entry?(state, issue) and
      not tracked?(state, issue) and
      lease_free?(issue, opts)
  end

  # A paused/deactivated entry can deliberately outlive its worker process.
  # Any current orchestrator entry is ownership evidence; only missing entries
  # are eligible for orphan recovery.
  @spec orchestrator_entry?(State.t(), Issue.t()) :: boolean()
  def orchestrator_entry?(state, issue) do
    Map.has_key?(state.running, issue.id) or
      Enum.any?(state.running, fn
        {_issue_id, %{identifier: current}} -> to_string(current) == issue.identifier
        _ -> false
      end)
  end

  defp tracked?(state, issue) do
    Map.has_key?(state.retry_attempts, issue.id) or
      TrackerTasks.running?(state, {:retry_poll, issue.id}) or
      TrackerTasks.running?(state, {:dispatch, issue.id}) or
      TrackerTasks.running?(state, {:dispatch_ownership, issue.id}) or
      Map.has_key?(state.auto_resume, issue.id) or
      Map.has_key?(state.dispatch_recovery.workspace_ownership.waits, issue.identifier) or
      Map.has_key?(state.dispatch_recovery.workspace_ownership.ready, issue.id) or
      budget_hold_deferred?(state, issue)
  end

  # A dispatch deferred by a local GitHub budget hold is still owned: the
  # dispatcher retries it on the next poll. CI lifecycle had already written
  # `in-progress` for the redispatch, so without this the sweep released the
  # label to rework mid-hold and raised a false orphan alert (Open-Games #29).
  # A hold that persists escalates to the attention decline, which ends this.
  defp budget_hold_deferred?(state, issue), do: Map.get(state.dispatch_declines, issue.id) == HoldDecline.hold_reason()

  @spec lease_free?(Issue.t(), keyword()) :: boolean()
  def lease_free?(issue, opts) do
    lookup = Keyword.get(opts, :ownership_fun, &current_lease/1)
    lookup.(issue.identifier) == :none
  end

  defp current_lease(identifier) do
    if Process.whereis(Aiur.Workspace.Ownership.Registry),
      do: Ownership.current(identifier),
      else: :none
  end
end
