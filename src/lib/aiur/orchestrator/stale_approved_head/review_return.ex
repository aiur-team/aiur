defmodule Aiur.Orchestrator.StaleApprovedHead.ReviewReturn do
  @moduledoc """
  Returns a ticket whose approval went stale to its reviewer.

  Under agent review the worker is the reviewer: the ticket moves to rework with a
  comment asking for a delta review. A human-approved ticket moves back to
  human-review. A ticket already being worked is left where it is.
  """

  require Logger

  alias Aiur.LandingWatch.{Journal, TicketLookup}
  alias Aiur.Orchestrator.TicketTransition

  @landing_states ["human-review", "ci-wait", "merging"]
  # `LandingWatch.TicketRouting`'s claim: one review request per pushed head.
  @request_claim "agent-review-request"

  @spec run(String.t(), integer(), map(), keyword()) :: :ok
  def run(ticket, pr_number, heads, opts) do
    agent? = Map.has_key?(heads, :agent_review)
    target = if agent?, do: "rework", else: "human-review"

    with {:ok, _ticket, state, _paused?, _held?} when state in @landing_states and state != target <- TicketLookup.ticket(ticket, opts),
         :ok <- transition(ticket, target, state, opts),
         :ok <- request(ticket, pr_number, heads, agent?, opts) do
      :ok
    else
      {:ok, _ticket, _state, _paused?, _held?} ->
        :ok

      other ->
        Logger.warning("stale approval review return failed issue_identifier=#{ticket} pr=#{pr_number} reason=#{inspect(other)}")
    end
  end

  defp transition(ticket, target, state, opts) do
    write = Keyword.get(opts, :transition_fun, &TicketTransition.write_state/3)
    write.(ticket, target, writer: :landing_watch, expected_state: state)
  end

  defp request(_ticket, _pr_number, _heads, false, _opts), do: :ok

  defp request(ticket, pr_number, %{approved_head_sha: approved, head_sha: head}, true, opts) do
    message =
      "PR ##{pr_number} moved from reviewed head `#{approved}` to `#{head}`, so it was withdrawn from landing. " <>
        "Run a delta review with `ce-code-review`, refresh the Local tests and Agent review evidence for this head, and hand off without pushing."

    case Journal.claim_alert(pr_number, head, @request_claim, opts) do
      {:ok, :new} -> post(ticket, pr_number, head, message, opts)
      {:ok, :already_claimed} -> :ok
      {:error, _} = error -> error
    end
  end

  defp post(ticket, pr_number, head, message, opts) do
    case Keyword.get(opts, :comment_fun, &Aiur.Tracker.create_comment/2).(ticket, message) do
      :ok ->
        :ok

      error ->
        _ = Journal.release_alert(pr_number, head, @request_claim, opts)
        error
    end
  end
end
