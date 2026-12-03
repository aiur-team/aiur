defmodule Aiur.Orchestrator.CiLifecycle.TerminalPR do
  @moduledoc false

  alias Aiur.GitHub.{Client, Config}
  alias Aiur.{Issue, Signal}
  alias Aiur.Orchestrator.CiLifecycle
  alias Aiur.Orchestrator.CiLifecycle.{Poll, Transition}
  alias Aiur.Orchestrator.{MergedPullRequestFinder, Reconciler, State, TrackerTasks}
  alias Aiur.Tracker.AgentWorkpad
  require Logger

  @doc false
  @spec route(State.t(), Issue.t(), map(), (-> State.t())) :: State.t()
  def route(state, issue, %{pull_request: %{"number" => _, "state" => _}} = result, continue) do
    if terminal_pr?(result) and (Transition.effective_ci_state(issue) == "ci-wait" or closed_ci_wait?(issue, result)) do
      route_terminal(state, issue, result)
    else
      continue.()
    end
  end

  def route(_state, _issue, _result, continue), do: continue.()

  @doc false
  @spec terminal_pr?(map()) :: boolean()
  def terminal_pr?(%{pull_request: %{"state" => state}}), do: state in ["merged", "closed"]
  def terminal_pr?(%{pending_reason: reason}), do: reason in [:pr_merged, :pr_closed_unmerged]
  def terminal_pr?(_result), do: false

  defp route_terminal(state, issue, result) do
    %{"number" => number, "state" => cause} = result.pull_request
    opts = result[:ci_recovery_opts] || []

    cond do
      cause == "merged" and closes_issue?(result.pull_request, to_string(issue.identifier || issue.id)) ->
        transition(state, issue, "done", "PR ##{number} merged and closes this ticket. Marking it done.", opts)

      terminal_handoff_held?(state, issue) ->
        state

      true ->
        read_workpad(state, issue, cause, number, opts)
    end
  end

  defp terminal_handoff_held?(state, issue) do
    closed_issue?(issue) or Issue.paused?(issue) or Issue.parked?(issue, Map.get(state.running, issue.id, %{})) or
      TrackerTasks.running?(state, {:ci, issue.id, :terminal_pr_workpad})
  end

  defp read_workpad(state, issue, cause, number, opts) do
    target = CiLifecycle.ci_target_for_issue(issue)
    observed = observation(state, target)

    Poll.run_ci_effect(state, issue, :terminal_pr_workpad, fn -> current_destination(issue, cause, opts) end, fn current, destination ->
      if destination in ["rework", "human-review"] and observation(current, target) == observed do
        transition(current, issue, destination, open_ticket_message(cause, number, destination), opts)
      else
        current
      end
    end)
  end

  defp current_destination(issue, cause, opts) do
    case MergedPullRequestFinder.open_for_ticket(issue.identifier, issue.pr_head_ref || issue.branch_name, opts) do
      {:ok, false} -> workpad_destination(issue, cause, opts)
      _open_or_unavailable -> :skip
    end
  end

  defp observation(state, target) do
    cache = state.ci_lifecycle.poll_cache[target] || %{}
    Map.take(cache, [:tracker_state, :decision, :pending_reason, :pr_number, :head_sha])
  end

  defp transition(state, issue, next_state, message, opts) do
    Transition.transition_ci_ticket(state, issue, next_state, fn transitioned ->
      notify_handoff(issue, next_state, message, opts)
      Reconciler.refresh_running_issue_state(transitioned, %{issue | state: next_state})
    end)
  end

  defp notify_handoff(issue, next_state, message, opts) do
    unless closed_issue?(issue) do
      post_terminal_comment(issue.identifier || issue.id, message)
      if next_state != "done", do: alert(issue, message, opts)
    end
  end

  defp post_terminal_comment(target, message) do
    case Aiur.Tracker.create_comment(target, message) do
      :ok -> :ok
      other -> Logger.warning("Terminal PR comment not posted: issue=#{target} reason=#{inspect(other)}")
    end
  end

  @doc false
  @spec workpad_destination(Issue.t(), String.t(), keyword()) :: String.t()
  def workpad_destination(issue, cause, opts) do
    fetch = Keyword.get(opts, :ci_wait_workpad_fetcher, &latest_workpad(&1, opts))

    case AgentWorkpad.checklist(fetch.(issue.identifier)) do
      %{done: done, total: total} when done < total -> "rework"
      %{done: done, total: done} -> "human-review"
      nil -> if cause == "merged" or "creator-facing" in List.wrap(issue.labels), do: "human-review", else: "rework"
    end
  end

  defp latest_workpad(identifier, opts) do
    with {number, ""} when number > 0 <- Integer.parse(to_string(identifier)),
         bot when is_binary(bot) <- Keyword.get_lazy(opts, :bot_account, &Config.bot_account/0),
         {:ok, comments, _etag} <- Client.fetch_issue_comments_conditional(number, Keyword.delete(opts, :etag)) do
      comments
      |> Enum.filter(fn comment ->
        login = get_in(comment, ["user", "login"])
        is_binary(login) and String.downcase(login) == String.downcase(bot) and AgentWorkpad.workpad?(comment["body"])
      end)
      |> Enum.max_by(&(&1["updated_at"] || ""), fn -> %{} end)
      |> Map.get("body")
    else
      _unavailable -> nil
    end
  end

  @doc false
  @spec open_ticket_message(String.t(), pos_integer(), String.t()) :: String.t()
  def open_ticket_message(cause, number, destination) do
    status = if cause == "merged", do: "merged", else: "closed without merging (`pr_closed_unmerged`)"
    action = if destination == "rework", do: "Returning this ticket to rework.", else: "Waiting in human review for a verdict."
    "PR ##{number} #{status}. #{action}"
  end

  @doc false
  @spec alert(Issue.t(), String.t(), keyword()) :: :ok
  def alert(issue, message, opts) do
    topic = "ticket.#{issue.identifier || issue.id}.pr.terminal_ci_wait"
    emitter = Keyword.get(opts, :alert_emitter, &Signal.alert/2)

    case emitter.(topic, issue: issue, central: true, message: message, reason: message, needs_attention: true) do
      :ok -> :ok
      error -> Logger.warning("Terminal PR attention not emitted: topic=#{topic} reason=#{inspect(error)}")
    end
  end

  defp closes_issue?(pull_request, target) do
    target in Enum.map(List.wrap(pull_request["closing_issue_numbers"]), &to_string/1)
  end

  defp closed_ci_wait?(issue, %{pull_request: %{"state" => "merged"}}) do
    closed_issue?(issue) and "ci-wait" in List.wrap(issue.state_labels)
  end

  defp closed_ci_wait?(_issue, _result), do: false

  defp closed_issue?(issue), do: String.downcase(to_string(issue.state || "")) == "closed"
end
