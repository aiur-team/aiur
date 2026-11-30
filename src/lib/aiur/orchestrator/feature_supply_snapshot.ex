defmodule Aiur.Orchestrator.FeatureSupplySnapshot do
  @moduledoc "Feature supply evidence from the dispatch snapshot; never fetches tracker data."

  alias Aiur.{Config, Issue, RunTelemetry}
  alias Aiur.GitHub.Tracker
  alias Aiur.Orchestrator.{DependencyGate, DispatchPolicy, Slots, StalledRootDecisions, State}
  alias Aiur.StartTrigger.ProgressStore

  @spec build(State.t(), [Issue.t()]) :: map()
  def build(state, issues) do
    {sample, _roots} = build_with_roots(state, issues)
    sample
  end

  @spec build_with_roots(State.t(), [Issue.t()]) :: {map(), [map()]}
  def build_with_roots(state, issues) do
    active = DispatchPolicy.active_state_set()
    terminal = DispatchPolicy.terminal_state_set()
    issues = Enum.uniq_by(issues, & &1.id)
    decisions = for issue <- issues, feature?(issue) or pending?(issue, state, active, terminal), do: {issue, cached(issue)}
    features = for {issue, cached} <- decisions, feature?(issue), do: decide(issue, cached, state, active, terminal)
    todos = Enum.filter(features, fn {issue, _} -> DispatchPolicy.state_slug(issue.state) == "todo" end)
    roots = blockers(decisions, state, active, terminal)
    {sample(state, features, todos, roots), roots}
  end

  defp sample(state, decisions, todos, roots) do
    %{
      free: Slots.available_slots(state),
      feature_ready: Enum.count(decisions, &match?({_, :dispatch}, &1)),
      declines:
        todos
        |> Enum.flat_map(fn {_, decision} ->
          case decision do
            {:skip, reason} -> [decline_key(reason)]
            :dispatch -> []
          end
        end)
        |> Enum.frequencies(),
      blockers: Enum.take(top_feature_blockers(roots), 5),
      non_feature_running: Enum.any?(state.running, fn {_, entry} -> State.active_running_entry?(entry) and not feature?(entry.issue) end)
    }
  end

  # Skip reasons may carry detail ({:foreign_owner, "nuc:todo"}); count by kind only.
  defp decline_key({kind, _detail}) when is_atom(kind), do: Atom.to_string(kind)
  defp decline_key(reason) when is_atom(reason), do: Atom.to_string(reason)
  defp decline_key(_reason), do: "unknown"

  @spec feature?(Issue.t()) :: boolean()
  def feature?(issue), do: RunTelemetry.work_kind(issue.labels || [], issue.title) == "feature"

  defp decide(issue, cached, state, active, terminal) do
    case cached do
      {:ok, hydrated} ->
        {hydrated, DispatchPolicy.dispatch_candidate_decision(hydrated, state, active, terminal, state.blocked_ticket_ids)}

      {:error, _unknown} ->
        # A cache miss cannot erase an independently known hold or prove readiness.
        case DispatchPolicy.dispatch_candidate_decision(issue, state, active, terminal, state.blocked_ticket_ids) do
          {:skip, reason} when reason != :dependency -> {issue, {:skip, reason}}
          _ -> {issue, {:skip, :dependency_unknown}}
        end
    end
  end

  defp cached(issue) do
    if Config.tracker_kind() == "github", do: Tracker.cached_blocked_by(issue), else: {:ok, issue}
  end

  defp blockers(decisions, state, active, terminal) do
    decisions
    |> Enum.flat_map(fn
      {_, {:ok, issue}} -> held_edges(issue, state, active, terminal)
      {_, {:error, _}} -> []
    end)
    |> Enum.group_by(fn {blocker, _feature?, _held?} -> StalledRootDecisions.root_key(blocker) end)
    |> Enum.map(fn {key, rows} -> root(key, rows) end)
  end

  defp held_edges(issue, state, active, terminal) do
    todo? = DispatchPolicy.state_slug(issue.state) == "todo"

    held_candidate? = pending?(issue, state, active, terminal)
    feature_todo? = todo? and feature?(issue)

    if feature_todo? or held_candidate? do
      issue
      |> DependencyGate.verdicts(terminal)
      |> Enum.reject(fn {_, verdict} -> match?({:satisfied, _}, verdict) end)
      |> Enum.filter(fn {blocker, _} -> is_binary(blocker[:id]) and blocker.id != "" end)
      |> Enum.uniq_by(fn {blocker, _} -> StalledRootDecisions.root_key(blocker) end)
      |> Enum.map(fn {blocker, verdict} -> {blocker, feature_todo?, held_candidate? and verdict != {:unknown, :stale}} end)
    else
      []
    end
  end

  defp pending?(issue, state, active, terminal) do
    DispatchPolicy.active_issue_state?(issue.state, active) and
      not DispatchPolicy.no_agent_work_state?(issue.state) and
      not DispatchPolicy.terminal_issue_state?(issue.state, terminal) and
      not issue.paused and not issue.parked and is_nil(issue.executor_owner) and
      not State.live_active_running_entry?(state.running[issue.id])
  end

  defp root(key, [{blocker, _, _} | _] = rows) do
    cross_repo? = blocker[:cross_repo?] == true
    progress = if cross_repo?, do: %{}, else: ProgressStore.lookup(blocker.id) || %{}

    %{
      key: key,
      id: blocker.id,
      identifier: if(cross_repo?, do: "#{blocker.repository}##{blocker.id}", else: blocker[:identifier] || blocker.id),
      url: blocker[:url],
      state: blocker[:state] || "unknown",
      labels: blocker[:labels] || [],
      cross_repo?: cross_repo?,
      held_count: Enum.count(rows, &elem(&1, 2)),
      feature_tickets: Enum.count(rows, &elem(&1, 1)),
      pr_number: progress[:pr_number],
      pr_state: pr_state(progress),
      pr_stage: progress[:stage]
    }
  end

  defp top_feature_blockers(roots) do
    roots
    |> Enum.filter(&(&1.feature_tickets > 0))
    |> Enum.sort_by(&{-&1.feature_tickets, &1.key})
    |> Enum.map(&Map.take(&1, [:id, :identifier, :state, :feature_tickets, :pr_number, :pr_state, :pr_stage]))
  end

  defp pr_state(%{closed_unmerged?: true}), do: "closed"
  defp pr_state(%{stage: :pr_merged}), do: "merged"
  defp pr_state(%{stage: stage}) when stage in [:pr_opened, :pr_ci_green, :pr_approved], do: "open"
  defp pr_state(_), do: "unknown"
end
