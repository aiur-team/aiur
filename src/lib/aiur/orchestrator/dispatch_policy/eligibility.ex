defmodule Aiur.Orchestrator.DispatchPolicy.Eligibility do
  @moduledoc """
  Per-issue eligibility predicates: state slots, authorization, and dependency holds. Public API stays on `Aiur.Orchestrator.DispatchPolicy`.
  """

  import Aiur.Orchestrator.DispatchPolicy.IssueStates

  alias Aiur.BuildQueue.Hints
  alias Aiur.{Commands, Config, Issue}
  alias Aiur.Orchestrator.{ConfirmedBlockers, DependencyGate, DispatchPolicy, DispatchPolicy.DesignGate, DispatchPolicy.Epic, DispatchPolicy.IssueStates, DispatchPolicy.SpendCap, Slots, State}

  require Logger

  # Kept as the pre-#2751 phrasing for the shapes that carry no nameable
  # blocker, so an unreadable hold still reads as a hold.
  @unknown_dependency_hold "blocked by a non-terminal dependency"

  @spec identity_decision(Issue.t(), MapSet.t(), MapSet.t()) :: :dispatch | {:skip, term()}
  def identity_decision(%Issue{state_labels: [_, _ | _] = state_labels} = issue, active_states, terminal_states) do
    winner = resolve_state_labels(state_labels)

    Logger.info(
      "Dispatch resolved contradictory state labels for issue_id=#{inspect(issue.id)} " <>
        "labels=#{inspect(state_labels)} -> #{inspect(winner)}"
    )

    identity_decision(%{issue | state: winner, state_labels: [winner]}, active_states, terminal_states)
  end

  def identity_decision(%Issue{} = issue, active_states, terminal_states) do
    cond do
      not valid_issue_shape?(issue) -> {:skip, :invalid_issue}
      Epic.issue?(issue) -> {:skip, :epic}
      true -> ordinary_identity_decision(issue, active_states, terminal_states)
    end
  end

  defp ordinary_identity_decision(issue, active_states, terminal_states) do
    cond do
      foreign_label = foreign_active_state_label(issue, active_states, terminal_states) -> {:skip, {:foreign_owner, foreign_label}}
      not issue_routable_to_worker?(issue) -> {:skip, :not_routable}
      decline = authorization_decline(issue, normalize_issue_state(issue.state)) -> {:skip, decline}
      not issue_not_paused?(issue) -> {:skip, :paused}
      not issue_not_parked?(issue) -> {:skip, :parked}
      not issue_not_executor_owned?(issue) -> {:skip, :executor_owned}
      DesignGate.held?(issue) -> {:skip, :design_required}
      true -> SpendCap.decision(issue)
    end
  end

  defp authorization_decline(_issue, state) when state in ~w(ci-wait human-review error), do: {:waiting_state, state}
  defp authorization_decline(%Issue{dispatch_authorization: :denied}, _state), do: :unauthorized

  defp authorization_decline(%Issue{} = issue, _state) do
    if issue_dispatch_authorization_deferred?(issue) or not issue_dispatch_authorized?(issue),
      do: {:authorization_deferred, issue.dispatch_authorization_reason || :provenance_unchecked}
  end

  defp valid_issue_shape?(%Issue{id: id, identifier: identifier, title: title, state: state}) do
    is_binary(id) and is_binary(identifier) and is_binary(title) and is_binary(state)
  end

  defp valid_issue_shape?(_issue), do: false

  defp foreign_active_state_label(%Issue{labels: labels}, active_states, terminal_states) do
    IssueStates.foreign_active_state_label(labels, Aiur.GitHub.Config.label_prefix(), active_states, terminal_states)
  end

  @spec state_slots_available?(term(), term()) :: boolean()
  def state_slots_available?(%Issue{id: id, state: issue_state}, %State{} = state) do
    limit = effective_state_limit(issue_state, state)
    used = running_issue_count_for_state(state.running, issue_state)
    normalized = normalize_issue_state(issue_state)
    pending = Slots.pending_resume_count(state, id, &same_issue_state?(&1, normalized))
    limit > used + pending
  end

  def state_slots_available?(_issue, _state), do: false

  defp same_issue_state?(%{issue: %Issue{state: state}}, normalized), do: normalize_issue_state(state) == normalized
  defp same_issue_state?(_entry, _normalized), do: false

  # Per-state cap honors explicit overrides in
  # `agent.max_concurrent_agents_by_state` first, then falls back to the
  # *session-aware* global limit. Without this, bumping the global cap at
  # runtime (←/→ in the agent list) had no effect on dispatch eligibility
  # because the per-state default was pinned to the workflow file value.
  @spec effective_state_limit(term(), State.t()) :: pos_integer()
  def effective_state_limit(issue_state, %State{} = state) do
    config = Config.settings!()
    normalized = normalize_issue_state(issue_state)

    Map.get(
      config.agent.max_concurrent_agents_by_state,
      normalized,
      Slots.max_concurrent_agent_limit(state)
    )
  end

  @spec running_issue_count_for_state(term(), term()) :: non_neg_integer()
  def running_issue_count_for_state(running, issue_state) when is_map(running) do
    normalized_state = normalize_issue_state(issue_state)

    Enum.count(running, fn
      {_id, %{issue: %Issue{state: state_name}} = entry} ->
        normalize_issue_state(state_name) == normalized_state and
          State.active_running_entry?(entry)

      _ ->
        false
    end)
  end

  @spec issue_not_paused?(Issue.t()) :: boolean()
  def issue_not_paused?(%Issue{} = issue), do: not Issue.paused?(issue)

  @spec issue_not_parked?(Issue.t()) :: boolean()
  def issue_not_parked?(%Issue{} = issue), do: not Issue.parked?(issue)

  @spec issue_not_executor_owned?(Issue.t()) :: boolean()
  def issue_not_executor_owned?(%Issue{executor_owner: owner}), do: not (is_binary(owner) and owner != "")

  @spec issue_routable_to_worker?(term()) :: boolean()
  def issue_routable_to_worker?(%Issue{assigned_to_worker: assigned_to_worker})
      when is_boolean(assigned_to_worker),
      do: assigned_to_worker

  def issue_routable_to_worker?(_issue), do: true

  @spec issue_dispatch_authorized?(term()) :: boolean()
  def issue_dispatch_authorized?(%Issue{dispatch_authorized?: authorized?})
      when is_boolean(authorized?), do: authorized?

  def issue_dispatch_authorized?(_issue), do: false

  # A deferred authorization (a transient budget hold / rate limit / transport
  # failure prevented the provenance fetch) is distinct from a verified denial.
  # Dispatch still skips the ticket this cycle (fail-closed), but the
  # orchestrator must never read `:deferred` as revocation — that would kill a
  # running agent over a 30-second throttle (#2409).
  @spec issue_dispatch_authorization_deferred?(term()) :: boolean()
  def issue_dispatch_authorization_deferred?(%Issue{dispatch_authorization: :deferred}), do: true
  def issue_dispatch_authorization_deferred?(_issue), do: false

  @spec issue_held_by_dependency?(term(), MapSet.t()) :: boolean()
  def issue_held_by_dependency?(%Issue{state: state, blocked_by: [_ | _]} = issue, terminal_states) when is_binary(state) do
    if normalize_issue_state(state) in ["todo", "in-progress", "rework"] or IssueStates.dispatch_decision(state, DispatchPolicy.active_state_set(), terminal_states) == :dispatch,
      do: holding_blockers(issue, terminal_states) != [],
      else: ConfirmedBlockers.holding(issue) != []
  end

  def issue_held_by_dependency?(%Issue{state: state} = issue, _terminal_states) when is_binary(state), do: ConfirmedBlockers.holding(issue) != []
  def issue_held_by_dependency?(_issue, _terminal_states), do: false

  @doc "The hydrated blockers whose effective start-trigger verdict still holds dispatch."
  @spec holding_blockers(term(), MapSet.t()) :: [term()]
  def holding_blockers(issue, terminal_states) do
    for {blocker, verdict} <- DependencyGate.verdicts(issue, terminal_states), not match?({:satisfied, _}, verdict), do: blocker
  end

  @spec optimistic_blockers(Issue.t()) :: [String.t()]
  def optimistic_blockers(issue) do
    for {%{id: id}, {:satisfied, :optimistic}} <- DependencyGate.verdicts(issue, DispatchPolicy.terminal_state_set()), do: id
  end

  @doc """
  Human-readable reason for a dependency hold, naming only the blockers that
  cause it.

  The dispatch log line used to `inspect/1` the whole `blocked_by` list, so a
  hold whose list happened to lead with a terminal blocker read as though a
  closed issue were blocking dispatch, and the one open blocker that mattered
  was invisible unless the reader dumped the list (#2751).
  """
  @spec describe_dependency_hold(term(), MapSet.t()) :: String.t()
  def describe_dependency_hold(%Issue{blocked_by: blockers} = issue, terminal_states) do
    {holding, details} = DependencyGate.hold_details(issue, terminal_states)
    description = describe_hold(holding, length(List.wrap(blockers)) - Enum.count(holding, &(not Map.get(&1, :confirmed?, false))))

    case {holding, details} do
      {[_ | _], []} -> description
      {[], []} when not is_list(blockers) -> description
      {_, []} -> description <> "; needs #{Hints.trigger_for(issue.id)}"
      {_, _} -> description <> " [#{Enum.join(details, "; ")}]; needs #{Hints.trigger_for(issue.id)}"
    end
  end

  def describe_dependency_hold(_issue, _terminal_states), do: @unknown_dependency_hold

  # Only ever reachable if a caller describes an issue that is not actually
  # held; the gate itself never produces an empty holding list here.
  defp describe_hold([], _ignored), do: @unknown_dependency_hold

  defp describe_hold(holding, ignored) do
    noun = if length(holding) == 1, do: "dependency", else: "dependencies"

    "blocked by open #{noun} " <>
      Enum.map_join(holding, ", ", &blocker_label/1) <> ignored_suffix(ignored)
  end

  defp ignored_suffix(count) when is_integer(count) and count > 0 do
    noun = if count == 1, do: "terminal dependency", else: "terminal dependencies"
    "; #{count} #{noun} ignored"
  end

  defp ignored_suffix(_count), do: ""

  defp blocker_label(%{identifier: identifier, confirmed?: true}), do: "confirmed blocker #{issue_number_sigil(identifier)}#{identifier} (waiting for merge or closure)"

  defp blocker_label(%{identifier: identifier} = blocker)
       when is_binary(identifier) and identifier != "" do
    "#{issue_number_sigil(identifier)}#{identifier} (#{blocker_state_label(blocker)})"
  end

  defp blocker_label(blocker), do: inspect(blocker)

  defp blocker_state_label(%{state: state}) when is_binary(state) and state != "", do: state
  defp blocker_state_label(_blocker), do: "unknown state"

  defp issue_number_sigil(identifier) do
    if Regex.match?(~r/\A\d+\z/, identifier), do: "#", else: ""
  end

  @doc """
  True when dispatch of the issue must be held for an open blocking Command,
  per the latest dispatch cycle's decision-store read.

  `blocked_ticket_ids` is a `MapSet` of ticket identifiers or repository-
  qualified keys with open blocking Commands. The gate is fail-closed: `:unavailable` (the decision store could
  not be read) returns true, because an open blocking Command is
  indistinguishable from an empty store when the store cannot be read.
  `:unavailable_released` admits dispatch after the ten-minute outage limit.
  `nil` means the dispatcher has yet to refresh the store snapshot.

  The Reconciler must NOT call this directly for its running-agent guard: it
  deliberately fails OPEN there (stopping healthy running agents on a store
  outage would be worse than letting a blocked agent run one more cycle), so
  it checks `MapSet` membership explicitly.
  """
  @spec blocked_on_decision?(Issue.t(), MapSet.t() | :unavailable | :unavailable_released | nil) :: boolean()
  def blocked_on_decision?(%Issue{} = issue, %MapSet{} = blocked) do
    MapSet.member?(blocked, Commands.decision_ticket_key(issue))
  end

  def blocked_on_decision?(_issue, :unavailable), do: true
  def blocked_on_decision?(_issue, _blocked), do: false
end
