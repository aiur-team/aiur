defmodule Aiur.Orchestrator.Dispatcher.Prevalidated do
  @moduledoc """
  Dependency gate shared by every dispatch that does not come through the poll
  path's own validation (#7797). Resume, orphan-release and recovery callers hand
  over an issue read without `blocked_by`, so `Launch.do_dispatch_issue/5` runs
  `check/2` for them; the poll path passes `dependency_checked: true` because it
  already hydrated. Fails closed when the blockers cannot be read.
  """

  alias Aiur.Issue
  alias Aiur.Orchestrator.ConfirmedBlockers
  alias Aiur.Orchestrator.Dispatcher.Candidates
  alias Aiur.Orchestrator.Dispatcher.Launch
  alias Aiur.Orchestrator.DispatchPolicy
  alias Aiur.Orchestrator.State
  alias Aiur.Tracker

  @doc false
  @spec check(term(), keyword()) :: {:ok, term()} | {:held, Issue.t()} | {:error, {:dependency_hydration_failed, term()}}
  def check(%Issue{} = issue, opts) do
    cond do
      Keyword.get(opts, :dependency_checked, false) ->
        gate({:ok, issue})

      ConfirmedBlockers.holding(issue) != [] ->
        {:held, issue}

      true ->
        hydrator = Keyword.get(opts, :blocked_by_hydrator, &Tracker.hydrate_blocked_by/1)
        issue |> hydrator.() |> gate()
    end
  end

  def check(issue, _opts), do: {:ok, issue}

  defp gate({:ok, %Issue{} = hydrated}) do
    if DispatchPolicy.issue_held_by_dependency?(hydrated, DispatchPolicy.terminal_state_set()),
      do: {:held, hydrated},
      else: {:ok, hydrated}
  end

  defp gate({:error, reason}), do: {:error, {:dependency_hydration_failed, reason}}
  defp gate(other), do: {:error, {:dependency_hydration_failed, other}}

  @doc false
  @spec dispatch_prevalidated_issue(State.t(), Issue.t(), keyword()) ::
          {{:ok, :started | :pending} | {:error, term()}, State.t()}
  def dispatch_prevalidated_issue(%State{} = state, %Issue{} = issue, opts \\ []) do
    case check(issue, opts) do
      {:ok, hydrated} -> Launch.dispatch_prevalidated_issue(state, hydrated, opts)
      {:held, hydrated} -> {{:error, :waiting_for_dependencies}, Candidates.maybe_emit_dispatch_decline(state, hydrated, :dependency)}
      {:error, {:dependency_hydration_failed, _}} -> {{:error, :dependency_hydration_failed}, state}
    end
  end
end
