defmodule Aiur.Orchestrator.CiLifecycle.ReviewBounce do
  @moduledoc """
  Bounds how often a red `ci-wait` or `human-review` head is sent back to rework.

  The same head that keeps returning red raises one attention through the
  rework-attempt bound instead of looping (#8749). A new head starts a fresh count.
  """

  alias Aiur.Issue
  alias Aiur.Orchestrator.CiLifecycle.Transition
  alias Aiur.Orchestrator.ReworkGate
  alias Aiur.Orchestrator.State

  @waiting_states ["ci-wait", "human-review"]

  @doc "Lets a red head through to rework unless it already bounced the limit."
  @spec gate(State.t(), Issue.t(), map()) :: {:ok, State.t()} | {:skip, State.t()}
  def gate(%State{} = state, %Issue{} = issue, result) do
    if tracked?(issue, result) do
      case ReworkGate.verify_rework_attempt(state, key(issue), result[:head_sha]) do
        {:ok, state} -> {:ok, state}
        {:skip, _reason, state} -> {:skip, state}
      end
    else
      {:ok, state}
    end
  end

  @doc "Counts a successful rework move against the head."
  @spec record(State.t(), Issue.t(), map()) :: State.t()
  def record(%State{} = state, %Issue{} = issue, result) do
    if tracked?(issue, result), do: State.bump_rework_attempt(state, key(issue), result[:head_sha]), else: state
  end

  defp tracked?(issue, result), do: Transition.effective_ci_state(issue) in @waiting_states and is_binary(result[:head_sha])
  defp key(issue), do: to_string(issue.id || issue.identifier)
end
