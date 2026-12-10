defmodule Aiur.Orchestrator.DependencyGate do
  @moduledoc "Dispatch prerequisite verdicts from hydrated states and recorded PR progress, without tracker I/O."

  alias Aiur.AgentRunner.DeclaredBlockers
  alias Aiur.BuildQueue.Hints
  alias Aiur.{Config, Issue, StartTrigger}
  alias Aiur.GitHub.Tracker
  alias Aiur.Orchestrator.{ConfirmedBlockers, DispatchPolicy}
  alias Aiur.Orchestrator.DispatchPolicy.IssueStates
  alias Aiur.StartTrigger.{Evidence, ProgressStore}
  alias Aiur.WorkflowEngine.StageRelease

  @spec verdicts(Issue.t(), MapSet.t()) :: [{map(), StartTrigger.verdict()}]
  def verdicts(issue, terminal_states) do
    confirmed = Enum.map(ConfirmedBlockers.holding(issue), &{&1, :pending})
    confirmed ++ Enum.map(evaluated_edges(issue, terminal_states), fn {blocker, _evidence, verdict} -> {blocker, verdict} end)
  end

  @spec hold_details(Issue.t(), MapSet.t()) :: {[map()], [String.t()]}
  def hold_details(issue, terminal_states) do
    trigger = Hints.trigger_for(issue.id)
    held = Enum.reject(evaluated_edges(issue, terminal_states), fn {_blocker, _evidence, verdict} -> match?({:satisfied, _}, verdict) end)
    confirmed = ConfirmedBlockers.holding(issue)
    details = Enum.map(held, fn {_blocker, evidence, verdict} -> StartTrigger.describe(trigger, evidence, verdict) end)
    {confirmed ++ Enum.map(held, &elem(&1, 0)), details}
  end

  defp evaluated_edges(%Issue{id: id, blocked_by: blockers} = issue, terminal_states) when is_list(blockers) and blockers != [] do
    blockers = planned_blockers(issue)
    trigger = Hints.trigger_for(id)
    if trigger == :pr_approved, do: ProgressStore.watch(for(%{id: id} = blocker <- blockers, is_binary(id), blocker[:cross_repo?] != true, do: id), trigger)
    now = System.system_time(:millisecond)
    max_age_ms = Hints.observation_max_age_ms()
    opts = [now_ms: now, max_age_ms: max_age_ms, not_planned: :satisfy]

    Enum.map(blockers, fn blocker ->
      evidence = evidence(blocker, terminal_states, now, max_age_ms)
      {blocker, evidence, StartTrigger.edge_verdict(trigger, evidence, opts)}
    end)
  end

  defp evaluated_edges(_issue, _terminal_states), do: []

  @doc """
  Returns native edges governed by the plan, excluding local declarations.

  A ticket whose workflow instance has a ready or running work stage has none: that stage's own
  `needs` are met, so an open parent does not hold it (#8848).
  """
  @spec planned_blockers(Issue.t()) :: [map()]
  def planned_blockers(%Issue{} = issue) do
    if StageRelease.lookup(issue.id), do: [], else: native_blockers(issue)
  end

  def planned_blockers(_issue), do: []

  @doc "The workflow stages that let `issue` dispatch past open `blocked_by` parents, with those parents; nil when no parent is released."
  @spec stage_release(Issue.t()) :: map() | nil
  def stage_release(%Issue{} = issue) do
    terminal_states = DispatchPolicy.terminal_state_set()

    with %{} = release <- StageRelease.lookup(issue.id),
         [_ | _] = open <- for(blocker <- native_blockers(issue), not terminal_blocker?(blocker, terminal_states), do: blocker[:identifier] || blocker[:id]) do
      Map.merge(release, %{reason: :workflow_stage_ready, open_parents: open})
    else
      _ -> nil
    end
  end

  @doc "Log suffix naming the workflow stages that released `issue` past open parents; empty otherwise."
  @spec describe_stage_release(Issue.t()) :: String.t()
  def describe_stage_release(issue) do
    case stage_release(issue) do
      nil -> ""
      %{stages: stages, open_parents: parents} -> " workflow_stage_release=#{Enum.map_join(stages, ",", & &1["stage"])} open_parents=#{Enum.join(parents, ",")}"
    end
  end

  defp terminal_blocker?(%{state: state}, terminal_states) when is_binary(state) do
    state = state |> String.trim() |> String.downcase()
    state == "not_planned" or IssueStates.terminal_issue_state?(state, terminal_states)
  end

  defp terminal_blocker?(_blocker, _terminal_states), do: false

  defp native_blockers(%Issue{blocked_by: blockers} = issue) when is_list(blockers) do
    ticket = issue.identifier || issue.id
    confirmed = DeclaredBlockers.confirmed(ticket)

    Enum.reject(blockers, fn blocker ->
      blocker[:cross_repo?] != true and
        (Map.has_key?(confirmed, blocker[:identifier] || blocker[:id]) or DeclaredBlockers.advisory_edge?(ticket, blocker))
    end)
  end

  defp native_blockers(_issue), do: []

  @spec cached_issue(Issue.t(), Issue.t() | nil) :: Issue.t()
  def cached_issue(issue, fallback \\ nil) do
    if Config.settings!().tracker.kind == "github" do
      case Tracker.cached_blocked_by(issue) do
        {:ok, hydrated} -> hydrated
        {:error, _unknown} -> fallback || issue
      end
    else
      issue
    end
  end

  @spec classify(Issue.t(), MapSet.t()) :: :ready | :optimistic | :held
  def classify(issue, terminal_states) do
    verdicts = verdicts(issue, terminal_states)

    cond do
      Enum.any?(verdicts, fn {_, verdict} -> not match?({:satisfied, _}, verdict) end) -> :held
      Enum.any?(verdicts, fn {_, verdict} -> verdict == {:satisfied, :optimistic} end) -> :optimistic
      true -> :ready
    end
  end

  defp evidence(%{state: state} = blocker, terminal_states, now, max_age_ms) when is_binary(state) do
    state = state |> String.trim() |> String.downcase()
    terminal? = state != "error" and (state == "not_planned" or IssueStates.terminal_issue_state?(state, terminal_states))
    row = if blocker[:cross_repo?], do: %{}, else: ProgressStore.lookup(Map.get(blocker, :id)) || %{}
    row_stage = fresh_stage(row, now, max_age_ms)
    # Final evidence never ages out; optimistic evidence is only as fresh as the label fetch.
    final? = terminal? or row_stage == :pr_merged

    %Evidence{
      identifier: Map.get(blocker, :identifier),
      issue_open?: not terminal?,
      state_reason: if(terminal?, do: "completed"),
      state_label: state,
      pr: if(Map.get(row, :closed_unmerged?, false), do: :closed_unmerged),
      pr_number: Map.get(row, :pr_number),
      stage_reached: row_stage,
      observed_at_ms: if(final?, do: now, else: Map.get(blocker, :observed_at_ms, now))
    }
  end

  defp evidence(blocker, _terminal_states, now, _max_age_ms),
    do: %Evidence{identifier: if(is_map(blocker), do: Map.get(blocker, :identifier)), observed_at_ms: now, unavailable_reason: :blocker_state_unreadable}

  defp fresh_stage(%{stage: stage, observed_at_ms: at}, now, max_age_ms) when is_integer(at) do
    if stage == :pr_merged or now - at <= max_age_ms, do: stage
  end

  defp fresh_stage(_row, _now, _max_age_ms), do: nil
end
