defmodule Aiur.AgentRunner.GitHubRefreshOutage do
  @moduledoc false

  require Logger
  import Bitwise, only: [<<<: 2]

  alias Aiur.AgentRunner.GitHubOutage
  alias Aiur.AgentRunner.TurnLoop
  alias Aiur.Issue

  @doc false
  @spec retry(map(), map(), Issue.t(), term(), term()) :: term()
  def retry(turn_context, app_session, issue, reason, original_error) do
    if GitHubOutage.retryable?(reason) do
      retry_until_recovered(turn_context, app_session, issue, reason, 0)
    else
      original_error
    end
  end

  defp retry_until_recovered(turn_context, app_session, issue, reason, attempt) do
    delay = min(1_000 * (1 <<< min(attempt, 6)), 60_000)
    Logger.warning("GitHub issue-state refresh unavailable for #{issue_context(issue)}; keeping worker session and retrying in #{delay}ms: #{inspect(reason)}")

    outage_since_ms = turn_context[:github_outage_since_ms] || System.monotonic_time(:millisecond)
    alerted? = GitHubOutage.maybe_alert(issue_context(issue), outage_since_ms, System.monotonic_time(:millisecond), turn_context[:github_outage_alerted?] == true)
    send(turn_context.orchestrator, {:worker_runtime_info, issue.id, %{activity_at: DateTime.utc_now()}})
    Process.sleep(delay)

    case TurnLoop.continue_with_issue?(issue, turn_context.issue_state_fetcher, Map.get(turn_context, :opts, [])) do
      {:error, {:issue_state_refresh_failed, next_reason}} = error ->
        if GitHubOutage.retryable?(next_reason) do
          retry_until_recovered(Map.merge(turn_context, %{github_outage_since_ms: outage_since_ms, github_outage_alerted?: alerted?}), app_session, issue, next_reason, attempt + 1)
        else
          error
        end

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
