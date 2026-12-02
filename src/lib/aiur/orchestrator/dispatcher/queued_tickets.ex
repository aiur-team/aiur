defmodule Aiur.Orchestrator.Dispatcher.QueuedTickets do
  @moduledoc false

  alias Aiur.{Config, Issue}
  alias Aiur.GitHub.Issues
  alias Aiur.Orchestrator.{AuthorizationDecline, DispatchPolicy, PauseGuard, State, WaitingReason}
  alias Aiur.Orchestrator.Dispatcher.Candidates
  import Aiur.Orchestrator.PauseGuard, only: [effective_paused?: 1]

  @type checks :: %{String.t() => {reference(), atom()}}
  @type listing_result :: {:ok, [Issue.t()], map()} | {:error, term()}
  @type observation :: {reference(), atom(), Issue.t() | nil}
  @type poll_result :: {listing_result(), %{String.t() => observation()}}

  @spec record(State.t(), [String.t()]) :: State.t()
  def record(state, identifiers) do
    if match?({:ok, %{tracker: %{kind: "github"}}}, Config.settings()) do
      checks =
        for identifier <- identifiers,
            {number, ""} <- [Integer.parse(to_string(identifier))],
            number > 0,
            into: state.explicit_queue_checks do
          {Integer.to_string(number), {make_ref(), :awaiting_poll}}
        end

      %{state | explicit_queue_checks: checks}
    else
      state
    end
  end

  @spec observe(checks(), listing_result(), keyword()) :: poll_result()
  def observe(checks, result, opts \\ [])

  def observe(checks, {:ok, issues, _cache} = result, opts) when map_size(checks) > 0 do
    fetch = Keyword.get(opts, :fetch_queued_fun, &Issues.fetch_queued_candidate/1)
    active = DispatchPolicy.active_state_set()
    terminal = DispatchPolicy.terminal_state_set()
    listed = Map.new(issues, &{&1.id, &1})

    observations =
      Map.new(checks, fn {number, {generation, prior}} ->
        {reason, issue} = observe_ticket(number, prior, Map.get(listed, number), active, terminal, fetch)
        {number, {generation, reason, issue}}
      end)

    {result, observations}
  end

  def observe(_checks, result, _fetch), do: {result, %{}}

  @spec listing_result(poll_result() | listing_result()) :: listing_result()
  def listing_result({result, _observations}), do: result
  def listing_result(result), do: result

  @spec apply_poll(State.t(), poll_result() | listing_result()) :: {:ok, [Issue.t()], State.t()} | {:error, term(), State.t()} | {:paused, State.t()}
  def apply_poll(state, _result) when effective_paused?(state), do: {:paused, state}

  def apply_poll(state, {{:ok, issues, cache}, observations}) do
    {state, issues} = apply_observations(state, issues, observations)
    Candidates.apply_candidate_result(state, {:ok, issues, cache})
  end

  def apply_poll(state, result), do: Candidates.apply_candidate_result(state, listing_result(result))

  defp observe_ticket(number, prior, issue, active, terminal, fetch) do
    cond do
      active_issue?(issue, active, terminal) -> {:listed, nil}
      prior in [:issue_not_found, :terminal_state] -> {prior, nil}
      true -> observe_lookup(fetch.(number), active, terminal)
    end
  end

  defp observe_lookup({:ok, %Issue{} = issue}, active, terminal) do
    cond do
      DispatchPolicy.terminal_issue_state?(issue.state, terminal) -> {:terminal_state, nil}
      active_issue?(issue, active, terminal) -> {:missing_from_listing, issue}
      is_nil(issue.state) -> {:missing_active_label, nil}
      true -> {:issue_not_active, nil}
    end
  end

  defp observe_lookup({:ok, nil}, _active, _terminal), do: {:issue_not_found, nil}
  defp observe_lookup({:error, {:github, _, %{status: 404}}}, _active, _terminal), do: {:issue_not_found, nil}
  defp observe_lookup({:error, {:github, kind, _detail}}, _active, _terminal) when kind in [:local_hold, :rate_limited], do: {:issue_lookup_rate_limited, nil}
  defp observe_lookup({:error, _}, _active, _terminal), do: {:issue_lookup_unavailable, nil}

  defp active_issue?(%Issue{} = issue, active, terminal) do
    state = DispatchPolicy.normalize_issue_state(issue.state)
    MapSet.member?(active, state) and not DispatchPolicy.terminal_issue_state?(state, terminal)
  end

  defp active_issue?(_issue, _active, _terminal), do: false

  defp apply_observations(state, issues, observations) do
    current = Enum.filter(observations, fn {number, {generation, _, _}} -> match?({^generation, _}, Map.get(state.explicit_queue_checks, number)) end)

    checks =
      Enum.reduce(current, state.explicit_queue_checks, fn {number, {generation, reason, _issue}}, checks ->
        if reason == :listed and Map.has_key?(state.running, number) do
          Map.delete(checks, number)
        else
          Map.put(checks, number, {generation, reason})
        end
      end)

    recovered = Map.new(for {number, {_, _, %Issue{} = issue}} <- current, do: {number, issue})
    issues = Enum.reject(issues, &Map.has_key?(recovered, &1.id))
    {%{state | explicit_queue_checks: checks}, issues ++ Map.values(recovered)}
  end

  @spec status_rows(State.t(), [map()]) :: [map()]
  def status_rows(state, idle) do
    idle_by_id = Map.new(idle, &{&1.issue_id, &1})

    for {number, {_generation, observation}} <- Enum.sort(state.explicit_queue_checks),
        not Map.has_key?(state.running, number),
        not Map.has_key?(state.retry_attempts, number) do
      row = Map.get(idle_by_id, number, %{})
      %{identifier: number, observation: observation, reason: status_reason(state, row, observation)}
    end
  end

  defp status_reason(state, row, observation) do
    cond do
      PauseGuard.paused?(state) -> "dispatch paused"
      state.candidate_snapshot_fresh? == false and observation in [:listed, :missing_from_listing, :awaiting_poll] -> "candidate listing unavailable"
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
