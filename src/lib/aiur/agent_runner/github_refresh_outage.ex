defmodule Aiur.AgentRunner.GitHubRefreshOutage do
  @moduledoc false

  require Logger
  import Bitwise, only: [<<<: 2]

  alias Aiur.GitHub.Access
  alias Aiur.Issue
  alias Aiur.Orchestrator.RetryEngine.PollFailure
  alias Aiur.AgentRunner.TurnLoop

  @doc false
  @spec retry(map(), map(), Issue.t(), term(), term()) :: term()
  def retry(turn_context, app_session, issue, reason, original_error) do
    if retryable_outage?(reason) do
      retry_until_recovered(turn_context, app_session, issue, reason, 0)
    else
      original_error
    end
  end

  defp retryable_outage?(reason) do
    is_nil(Aiur.LocalBudgetHold.reason(reason)) and Access.retryable_github_error?(reason) and not rate_limited?(reason)
  end

  defp rate_limited?({:github, :rate_limited, _details}), do: true
  defp rate_limited?(_reason), do: false

  defp retry_until_recovered(turn_context, app_session, issue, reason, attempt) do
    delay = min(1_000 * (1 <<< min(attempt, 6)), 60_000)
    Logger.warning("GitHub issue-state refresh unavailable for #{issue_context(issue)}; keeping worker session and retrying in #{delay}ms: #{inspect(reason)}")

    outage_since_ms = turn_context[:github_outage_since_ms] || System.monotonic_time(:millisecond)
    alerted? = PollFailure.maybe_alert_github_outage(issue_context(issue), outage_since_ms, System.monotonic_time(:millisecond), turn_context[:github_outage_alerted?] == true)
    Process.sleep(delay)

    case TurnLoop.continue_with_issue?(issue, turn_context.issue_state_fetcher, Map.get(turn_context, :opts, [])) do
      {:error, {:issue_state_refresh_failed, next_reason}} = error ->
        if retryable_outage?(next_reason) do
          retry_until_recovered(Map.merge(turn_context, %{github_outage_since_ms: outage_since_ms, github_outage_alerted?: alerted?}), app_session, issue, next_reason, attempt + 1)
        else
          error
        end

      {:error, _reason} = error ->
        error

      {:continue, refreshed_issue} ->
        if is_nil(turn_context.max_turns) or turn_context.turn_number < turn_context.max_turns do
          TurnLoop.continue_issue_turn(%{turn_context | issue: refreshed_issue, turn_number: turn_context.turn_number + 1}, app_session)
        else
          TurnLoop.return_completed(turn_context, refreshed_issue)
        end

      {:done, refreshed_issue} ->
        TurnLoop.return_completed(turn_context, refreshed_issue)
    end
  end

  defp issue_context(%Issue{identifier: identifier}) when is_binary(identifier), do: identifier
  defp issue_context(%Issue{id: id}), do: id
end
