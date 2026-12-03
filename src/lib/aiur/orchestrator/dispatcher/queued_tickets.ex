defmodule Aiur.Orchestrator.Dispatcher.QueuedTickets do
  @moduledoc false

  import Aiur.Orchestrator.PauseGuard, only: [effective_paused?: 1]

  alias Aiur.{Config, Issue, Signal}
  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.GitHub.Issues
  alias Aiur.Orchestrator.{AuthorizationDecline, DispatchPolicy, PauseGuard, State, TrackerTasks, WaitingReason}
  alias Aiur.Orchestrator.Dispatcher.Candidates

  @mismatch_topic "system.github.todo_listing_disagreement"

  @type repository :: {String.t(), String.t()}
  @type checks :: %{{String.t(), String.t(), String.t()} => {reference(), atom()}}
  @type listing_result :: {:ok, [Issue.t()], map()} | {:error, term()}
  @type poll_result :: {listing_result(), {repository(), checks(), map()}}

  @spec record(State.t(), [String.t()]) :: State.t()
  def record(state, identifiers) do
    case repository() do
      {:ok, {owner, repo} = scope} ->
        checks =
          for identifier <- identifiers,
              {number, ""} <- [Integer.parse(to_string(identifier))],
              number > 0,
              into: scoped_checks(state.explicit_queue_checks, scope) do
            {{owner, repo, Integer.to_string(number)}, {make_ref(), :awaiting_poll}}
          end

        %{state | explicit_queue_checks: checks}

      :unavailable ->
        state
    end
  end

  @spec start_poll(State.t(), (-> listing_result()), (State.t(), poll_result() | listing_result() -> State.t()), keyword()) :: State.t()
  def start_poll(state, fetch, apply_result, opts \\ []) do
    checks = state.explicit_queue_checks

    TrackerTasks.start(state, :dispatch_poll, fn -> {repository(), fetch.()} end, fn
      current, {{:ok, scope}, {:ok, _issues, _cache} = listing} -> start_supplement(current, scope, checks, listing, apply_result, opts)
      current, {:error, _reason} = error -> apply_result.(current, error)
      current, {_scope, listing} -> apply_result.(current, listing)
    end)
  end

  # A failed optional read must still admit candidates from the completed REST listing.
  defp start_supplement(state, scope, checks, {:ok, issues, cache}, apply_result, opts) do
    fetch = fn -> supplement_active_todo(scope, issues, cache, opts) end
    checks = scoped_checks(checks, scope)

    TrackerTasks.start(state, :dispatch_poll, fetch, fn current, result ->
      {candidates, observation} = supplement_result(issues, result)
      apply_result.(current, {{:ok, candidates, cache}, {scope, checks, observation}})
    end)
  end

  defp supplement_result(issues, {:error, _reason}), do: {issues, %{status: :unavailable, recovered: MapSet.new(), disagree?: false}}
  defp supplement_result(_issues, result), do: result

  defp supplement_active_todo(scope, issues, cache, opts) do
    if MapSet.member?(DispatchPolicy.active_state_set(), "todo") do
      Issues.supplement_todo_candidates(scope, issues, cache, opts)
    else
      {issues, %{status: :disabled, recovered: MapSet.new(), disagree?: false}}
    end
  end

  @spec listing_result(poll_result() | listing_result()) :: listing_result()
  def listing_result({:error, _reason} = result), do: result
  def listing_result({result, _observation}), do: result
  def listing_result(result), do: result

  @spec apply_poll(State.t(), poll_result() | listing_result()) :: {:ok, [Issue.t()], State.t()} | {:error, term(), State.t()} | {:paused, State.t()}
  def apply_poll(state, _result) when effective_paused?(state), do: {:paused, state}

  def apply_poll(state, {{:ok, issues, _cache} = listing, {scope, checks, observation}}) do
    if repository() == {:ok, scope} do
      state
      |> observe_checks(scope, checks, issues, observation)
      |> update_listing_alert(scope, observation)
      |> Candidates.apply_candidate_result(listing)
    else
      Candidates.apply_candidate_result(state, {:error, :candidate_repository_changed})
    end
  end

  def apply_poll(state, result), do: Candidates.apply_candidate_result(state, listing_result(result))

  defp repository do
    with {:ok, %{tracker: %{kind: "github"}}} <- Config.settings(),
         {:ok, {owner, repo}} <- GitHubConfig.configured_repo() do
      {:ok, {String.downcase(owner), String.downcase(repo)}}
    else
      _ -> :unavailable
    end
  end

  defp scoped_checks(checks, {owner, repo}), do: Map.filter(checks, fn {{entry_owner, entry_repo, _}, _} -> entry_owner == owner and entry_repo == repo end)

  defp observe_checks(state, scope, checks, issues, observation) do
    active = DispatchPolicy.active_state_set()
    listed = MapSet.new(for %Issue{id: id, state: issue_state} <- issues, DispatchPolicy.active_issue_state?(issue_state, active), do: id)

    updated =
      state.explicit_queue_checks
      |> scoped_checks(scope)
      |> Map.reject(fn {{_, _, number}, _} -> Map.has_key?(state.running, number) end)
      |> Map.new(fn {key, {generation, prior}} ->
        reason = if match?({^generation, _}, Map.get(checks, key)), do: observe_ticket(elem(key, 2), listed, observation), else: prior
        {key, {generation, reason}}
      end)

    %{state | explicit_queue_checks: updated}
  end

  defp observe_ticket(number, listed, observation) do
    cond do
      MapSet.member?(observation.recovered, number) -> :missing_from_listing
      MapSet.member?(listed, number) -> :listed
      observation.status == :complete -> :not_in_candidate_listings
      observation.status == :partial -> :todo_listing_partial
      observation.status == :disabled -> :todo_not_active
      true -> :todo_listing_unavailable
    end
  end

  defp update_listing_alert(state, scope, %{disagree?: true}) when state.todo_listing_disagreement != scope do
    emit = Signal.agent_alert(@mismatch_topic, "GitHub REST and GraphQL returned different todo candidates for #{repo_name(scope)}.", needs_attention: true, event_source: :system)
    if emit == :ok, do: %{state | todo_listing_disagreement: scope}, else: state
  end

  defp update_listing_alert(state, scope, %{status: :complete, disagree?: false}) when state.todo_listing_disagreement == scope do
    emit = Signal.agent_alert(@mismatch_topic <> ".resolved", "GitHub REST and GraphQL agree on todo candidates for #{repo_name(scope)}.", event_source: :system)
    if emit == :ok, do: %{state | todo_listing_disagreement: nil}, else: state
  end

  defp update_listing_alert(state, _scope, _observation), do: state

  defp repo_name({owner, repo}), do: "#{owner}/#{repo}"

  @spec status_rows(State.t(), [map()]) :: [map()]
  def status_rows(state, idle) do
    idle_by_id = Map.new(idle, &{&1.issue_id, &1})

    for {:ok, scope} <- [repository()],
        {{_owner, _repo, number}, {_generation, observation}} <- Enum.sort(scoped_checks(state.explicit_queue_checks, scope)),
        not Map.has_key?(state.running, number),
        not Map.has_key?(state.retry_attempts, number) do
      row = Map.get(idle_by_id, number, %{})
      %{identifier: number, repository: repo_name(scope), observation: observation, reason: status_reason(state, row, observation)}
    end
  end

  defp status_reason(state, row, observation) do
    cond do
      PauseGuard.paused?(state) -> "dispatch paused"
      state.candidate_snapshot_fresh? == false -> "candidate listing unavailable"
      observation in [:listed, :missing_from_listing] -> candidate_reason(row, observation)
      true -> observation_reason(observation)
    end
  end

  defp candidate_reason(%{dispatch_decline_reason: reason}, _observation) when not is_nil(reason), do: AuthorizationDecline.render(reason)
  defp candidate_reason(%{waiting_reason: reason}, _observation) when not is_nil(reason), do: WaitingReason.render(reason)
  defp candidate_reason(_row, observation), do: observation_reason(observation)

  defp observation_reason(:listed), do: "waiting for dispatch"
  defp observation_reason(observation), do: observation |> Atom.to_string() |> String.replace("_", " ")
end
