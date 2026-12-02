defmodule Aiur.Orchestrator.CiWaitDraftStall do
  @moduledoc false

  alias Aiur.{AlertFeed, Config, Issue, Signal}
  alias Aiur.Orchestrator.CiLifecycle.TerminalPR
  alias Aiur.Orchestrator.{LifecycleFence, MergedPullRequestFinder, State, TicketTransition, TrackerTasks}
  require Logger

  @spec reconcile(State.t(), Issue.t(), map(), boolean(), keyword()) :: State.t()
  def reconcile(state, issue, result, in_ci_wait?, opts) do
    target = target(issue)

    if is_binary(target) do
      state = ensure_seeded(state, opts)

      # #8102: a ci-wait ticket with no open PR waits for CI that never comes; recover it like a stuck draft.
      if in_ci_wait? and (Map.get(result, :pending_reason) == :draft_pull_request or no_pr?(result)) do
        observe(state, issue, result, target, opts)
      else
        clear(state, target, opts)
      end
    else
      state
    end
  end

  @spec resolve_departed(State.t(), [String.t()], keyword()) :: State.t()
  def resolve_departed(state, targets, opts) do
    state = ensure_seeded(state, opts)

    tracked =
      (Map.keys(since_map(state)) ++
         MapSet.to_list(alerts(state)) ++
         MapSet.to_list(recovered(state)))
      |> Enum.uniq()

    state = Enum.reduce(tracked -- targets, state, fn target, acc -> clear(acc, target, opts) end)
    retry_pending_alerts(state, opts)
  end

  defp observe(state, issue, result, target, opts) do
    now_ms = Keyword.get(opts, :ci_wait_draft_now_ms, System.monotonic_time(:millisecond))
    kind = if no_pr?(result), do: :missing_pr, else: :draft
    {state, since} = observe_episode(state, target, kind, now_ms, opts)
    timeout_ms = Keyword.get(opts, :ci_wait_draft_timeout_minutes, 60) * 60_000
    recovery_alerted? = MapSet.member?(alerts(state), target)

    cond do
      held?(state, issue) -> put_since(state, Map.put(since_map(state), target, {kind, now_ms}))
      live_worker?(state, issue) -> put_since(state, Map.put(since_map(state), target, {kind, now_ms}))
      MapSet.member?(recovered(state), target) -> state
      now_ms - since >= timeout_ms -> unless_merged(state, issue, result, target, opts, &recover/5)
      now_ms - since >= Keyword.get(opts, :ci_wait_rewake_minutes, Config.ci_wait_rewake_minutes()) * 60_000 and not recovery_alerted? -> unless_merged(state, issue, result, target, opts, &emit/5)
      true -> state
    end
  end

  defp observe_episode(state, target, kind, now_ms, opts) do
    case Map.get(since_map(state), target) do
      {^kind, since} ->
        {state, since}

      previous ->
        state = if previous, do: clear(state, target, opts), else: state
        {put_since(state, Map.put(since_map(state), target, {kind, now_ms})), now_ms}
    end
  end

  # #8255: a ci-wait ticket whose PR already merged needs a person to verify and close it, not "No open PR".
  # The lookup is network I/O, so it runs in a tracker task, once per stall episode.
  defp unless_merged(state, issue, result, target, opts, action) do
    case no_pr?(result) && Map.fetch(merged(state), target) do
      {:ok, terminal} when is_tuple(terminal) ->
        hand_off_terminal(state, issue, target, terminal, opts)

      :error ->
        now_ms = Keyword.get(opts, :ci_wait_draft_now_ms, System.monotonic_time(:millisecond))

        case retry_after(state, target) do
          retry_at when is_integer(retry_at) and retry_at > now_ms -> state
          _ready -> look_up_merged(state, issue, result, target, opts, action, now_ms)
        end

      _open_draft_or_none ->
        action.(state, issue, result, target, opts)
    end
  end

  defp look_up_merged(state, issue, result, target, opts, action, now_ms) do
    key = {:ci_wait_merged_pr, target}

    if TrackerTasks.running?(state, key) do
      state
    else
      fetch = fn -> find_terminal_destination(issue, opts) end
      TrackerTasks.run(state, key, fetch, &apply_merged(&1, &2, issue, result, target, opts, action, now_ms))
    end
  end

  defp find_terminal_destination(issue, opts) do
    case MergedPullRequestFinder.find_terminal(issue.identifier, issue.pr_head_ref || issue.branch_name, opts) do
      {:ok, %{"number" => number} = pull} when is_integer(number) ->
        cause = terminal_cause(pull)
        {:ok, {number, cause, TerminalPR.workpad_destination(issue, cause, opts)}}

      other ->
        other
    end
  end

  defp terminal_cause(%{"merged_at" => nil}), do: "closed"
  defp terminal_cause(%{"pull_request" => %{"merged_at" => nil}}), do: "closed"
  defp terminal_cause(_pull), do: "merged"

  defp apply_merged(state, found, issue, result, target, opts, action, now_ms) do
    # The episode ended while the lookup ran.
    if not Map.has_key?(since_map(state), target) or MapSet.member?(recovered(state), target) or held?(state, issue) or live_worker?(state, issue) do
      state
    else
      case found do
        {:ok, found} when is_tuple(found) ->
          state |> clear_merged_failure(target) |> put_merged(target, found) |> hand_off_terminal(issue, target, found, opts)

        {:ok, :open} ->
          cleared = clear_merged_failure(state, target)
          put_merge_failure(cleared, target, %{retry_at_ms: now_ms + 60_000})

        {:ok, nil} ->
          state |> clear_merged_failure(target) |> put_merged(target, :none) |> action.(issue, result, target, opts)

        _unknown ->
          retry_failed_lookup(state, issue, result, target, opts, action, now_ms)
      end
    end
  end

  defp retry_failed_lookup(state, issue, result, target, opts, action, now_ms) do
    {failures, retry_delay} = next_merge_retry(state, target, opts)
    state = put_merge_failure(state, target, %{failures: failures, retry_at_ms: now_ms + retry_delay})

    if failures >= 3, do: action.(state, issue, result, target, opts), else: state
  end

  defp hand_off_terminal(state, issue, target, {number, cause, destination}, opts) do
    issue_id = issue.id || issue.identifier
    comment = Keyword.get(opts, :draft_stall_comment, fn id, body -> TicketTransition.write_comment(id, body, writer: :ci_lifecycle, tracker: Keyword.get(opts, :tracker, Aiur.Tracker)) end)
    key = if destination == "rework", do: :draft_stall_transition, else: :merged_pr_transition
    transition = Keyword.get(opts, key, fn current, ticket -> transition_to(current, ticket, destination, opts) end)
    message = TerminalPR.open_ticket_message(cause, number, destination)

    with :ok <- if(MapSet.member?(commented(state), target), do: :ok, else: comment.(issue_id, message)),
         state = put_commented(state, MapSet.put(commented(state), target)),
         {:ok, state} <- transition.(state, issue) do
      TerminalPR.alert(issue, message, opts)
      put_recovered(state, MapSet.put(recovered(state), target))
    else
      {:error, reason, kept} ->
        Logger.warning("Terminal PR CI-wait handoff failed: ticket=#{target} pr=##{number} reason=#{inspect(reason)}")
        kept

      other ->
        Logger.warning("Terminal PR CI-wait handoff failed: ticket=#{target} pr=##{number} result=#{inspect(other)}")
        state
    end
  end

  defp held?(%State{} = state, %Issue{} = issue) do
    running_entry = running_entry(state, issue)

    Issue.paused?(issue) or Issue.parked?(issue, running_entry || %{}) or
      LifecycleFence.handoff_blocked?(state, issue) or
      match?(%{control: %{status: :paused}}, running_entry)
  end

  defp live_worker?(state, issue) do
    case running_entry(state, issue) do
      %{pid: pid, control: %{status: status}} when is_pid(pid) and status in [:working, :starting, :resuming] -> Process.alive?(pid)
      _ -> false
    end
  end

  defp running_entry(state, issue), do: Map.get(state.running, issue.id || issue.identifier)

  defp recover(state, issue, result, target, opts) do
    message = if no_pr?(result), do: "No open PR; commit, push and open the PR", else: "PR is still a draft; finish and mark ready"
    issue_id = issue.id || issue.identifier
    comment = Keyword.get(opts, :draft_stall_comment, fn id, body -> TicketTransition.write_comment(id, body, writer: :ci_lifecycle, tracker: Keyword.get(opts, :tracker, Aiur.Tracker)) end)
    transition = Keyword.get(opts, :draft_stall_transition, fn current, ticket -> transition_to(current, ticket, "rework", opts) end)

    if MapSet.member?(commented(state), target) do
      continue_recovery(state, issue, result, target, opts, transition)
    else
      case comment.(issue_id, message) do
        :ok ->
          state = put_commented(state, MapSet.put(commented(state), target))
          continue_recovery(state, issue, result, target, opts, transition)

        {:error, reason} ->
          Logger.warning("Draft CI-wait recovery comment failed: ticket=#{target} reason=#{inspect(reason)}")
          state

        other ->
          Logger.warning("Draft CI-wait recovery comment returned unexpected result: ticket=#{target} result=#{inspect(other)}")
          state
      end
    end
  end

  defp continue_recovery(state, issue, result, target, opts, transition) do
    state = if MapSet.member?(alerts(state), target), do: state, else: emit(state, issue, result, target, opts)
    state = if MapSet.member?(alerts(state), target), do: put_pending_alert(state, target, nil), else: put_pending_alert(state, target, %{issue: issue, result: result})
    finish_recovery(transition.(state, issue), state, issue, result, target, opts)
  end

  defp finish_recovery({:ok, state}, _previous_state, issue, result, target, _opts) do
    state = put_recovered(state, MapSet.put(recovered(state), target))
    if MapSet.member?(alerts(state), target), do: state, else: put_pending_alert(state, target, %{issue: issue, result: result})
  end

  defp finish_recovery({:error, reason, state}, _previous_state, _issue, _result, target, _opts) do
    Logger.warning("Draft CI-wait recovery transition failed: ticket=#{target} reason=#{inspect(reason)}")
    state
  end

  defp finish_recovery(other, previous_state, _issue, _result, target, _opts) do
    Logger.warning("Draft CI-wait recovery transition returned unexpected result: ticket=#{target} result=#{inspect(other)}")
    previous_state
  end

  defp transition_to(state, issue, ticket_state, opts) do
    if LifecycleFence.handoff_blocked?(state, issue) do
      {:error, :lifecycle_fence, state}
    else
      opts =
        Keyword.merge(expected_state_opts(issue),
          writer: :ci_lifecycle,
          current_labels: List.wrap(issue.labels),
          tracker: Keyword.get(opts, :tracker, Aiur.Tracker)
        )

      case TicketTransition.write_state(to_string(issue.id || issue.identifier), ticket_state, opts) do
        :ok -> {:ok, state}
        {:error, reason} -> {:error, reason, state}
      end
    end
  end

  defp expected_state_opts(%Issue{state: state}) when is_binary(state), do: [expected_state: state]
  defp expected_state_opts(_issue), do: []

  defp emit(state, issue, result, target, opts) do
    topic = "ticket.#{target}.pr.draft_ci_wait"

    message =
      if no_pr?(result),
        do: "Ticket #{target} is in ci-wait with no open PR; commit, push and open the PR",
        else: "Ticket #{target} PR ##{Map.get(result, :pr_number) || "unknown"} is still a draft; finish and mark ready"

    case alert_emitter(opts).(topic, issue: issue, central: true, message: message, reason: message, needs_attention: true) do
      :ok -> put_alerts(state, MapSet.put(alerts(state), target))
      {:error, reason} -> log_failure(topic, reason, state)
    end
  end

  defp no_pr?(result), do: Map.get(result, :pending_reason) in [:open_pr_not_yet_visible, :open_pr_no_longer_visible]

  defp clear(state, target, opts) do
    state = TrackerTasks.cancel(state, {:ci_wait_merged_pr, target})
    state = put_since(state, Map.delete(since_map(state), target))
    state = put_recovered(state, MapSet.delete(recovered(state), target))
    state = put_commented(state, MapSet.delete(commented(state), target))
    state = clear_merged_failure(state, target)
    state = if Map.has_key?(merged(state), target), do: %{state | ci_lifecycle: Map.put(state.ci_lifecycle, :ci_wait_draft_merged, Map.delete(merged(state), target))}, else: state

    if MapSet.member?(alerts(state), target) do
      topic = "ticket.#{target}.pr.draft_ci_wait.resolved"

      case alert_emitter(opts).(topic,
             issue: %Issue{id: target, identifier: target},
             central: true,
             message: "Ticket #{target} is no longer waiting on draft PR checks",
             reason: "The PR is ready or no longer visible.",
             needs_attention: false
           ) do
        :ok -> put_alerts(state, MapSet.delete(alerts(state), target))
        {:error, reason} -> log_failure(topic, reason, state)
      end
    else
      state
    end
  end

  defp ensure_seeded(state, opts) do
    if is_nil(Map.get(state.ci_lifecycle, :ci_wait_draft_alerts)) do
      state |> put_alerts(load_alerts(opts))
    else
      state
    end
  end

  defp retry_pending_alerts(state, opts) do
    Enum.reduce(pending_alerts(state), state, fn {target, %{issue: issue, result: result}}, acc ->
      acc = if MapSet.member?(alerts(acc), target), do: acc, else: emit(acc, issue, result, target, opts)
      if MapSet.member?(alerts(acc), target), do: put_pending_alert(acc, target, nil), else: acc
    end)
  end

  defp load_alerts(opts) do
    case Keyword.fetch(opts, :ci_wait_draft_alert_loader) do
      {:ok, loader} -> loader.()
      :error -> [needs_attention: true] |> AlertFeed.list() |> Enum.reduce(MapSet.new(), &collect_target/2)
    end
  end

  defp collect_target(%{"topic" => "ticket." <> rest}, acc) do
    case String.split(rest, ".", parts: 3) do
      [target, "pr", "draft_ci_wait"] -> MapSet.put(acc, target)
      _ -> acc
    end
  end

  defp collect_target(_alert, acc), do: acc
  defp target(%Issue{identifier: identifier}) when is_binary(identifier) and identifier != "", do: identifier
  defp target(%Issue{id: id}) when is_binary(id) and id != "", do: id
  defp target(_issue), do: nil
  defp since_map(state), do: Map.get(state.ci_lifecycle, :ci_wait_draft_since, %{})
  defp alerts(state), do: Map.get(state.ci_lifecycle, :ci_wait_draft_alerts) || MapSet.new()
  defp put_since(state, since), do: %{state | ci_lifecycle: Map.put(state.ci_lifecycle, :ci_wait_draft_since, since)}
  defp put_alerts(state, items), do: %{state | ci_lifecycle: Map.put(state.ci_lifecycle, :ci_wait_draft_alerts, items)}
  defp recovered(state), do: Map.get(state.ci_lifecycle, :ci_wait_draft_recovered, MapSet.new())
  defp put_recovered(state, targets), do: %{state | ci_lifecycle: Map.put(state.ci_lifecycle, :ci_wait_draft_recovered, targets)}
  defp commented(state), do: Map.get(state.ci_lifecycle, :ci_wait_draft_comments, MapSet.new())
  defp put_commented(state, targets), do: %{state | ci_lifecycle: Map.put(state.ci_lifecycle, :ci_wait_draft_comments, targets)}
  defp merged(state), do: Map.get(state.ci_lifecycle, :ci_wait_draft_merged, %{})
  defp put_merged(state, target, found), do: %{state | ci_lifecycle: Map.put(state.ci_lifecycle, :ci_wait_draft_merged, Map.put(merged(state), target, found))}
  defp merge_failures(state), do: Map.get(state.ci_lifecycle, :ci_wait_draft_merged_failures, %{})
  defp retry_after(state, target), do: get_in(merge_failures(state), [target, :retry_at_ms])

  defp next_merge_retry(state, target, opts) do
    failures = (get_in(merge_failures(state), [target, :failures]) || 0) + 1
    rewake_ms = Keyword.get(opts, :ci_wait_rewake_minutes, Config.ci_wait_rewake_minutes()) * 60_000
    {failures, min(60_000 * trunc(:math.pow(2, failures - 1)), rewake_ms)}
  end

  defp put_merge_failure(state, target, failure), do: %{state | ci_lifecycle: Map.put(state.ci_lifecycle, :ci_wait_draft_merged_failures, Map.put(merge_failures(state), target, failure))}

  # Leave state untouched when nothing failed, so pending CI stays idempotent.
  defp clear_merged_failure(state, target) do
    case merge_failures(state) do
      %{^target => _} = failures -> %{state | ci_lifecycle: Map.put(state.ci_lifecycle, :ci_wait_draft_merged_failures, Map.delete(failures, target))}
      _ -> state
    end
  end

  defp pending_alerts(state), do: Map.get(state.ci_lifecycle, :ci_wait_draft_pending_alerts, %{})
  defp put_pending_alert(state, target, nil), do: %{state | ci_lifecycle: Map.update(state.ci_lifecycle, :ci_wait_draft_pending_alerts, %{}, &Map.delete(&1, target))}
  defp put_pending_alert(state, target, pending), do: %{state | ci_lifecycle: Map.update(state.ci_lifecycle, :ci_wait_draft_pending_alerts, %{target => pending}, &Map.put(&1, target, pending))}
  defp alert_emitter(opts), do: Keyword.get(opts, :alert_emitter, &Signal.alert/2)

  defp log_failure(topic, reason, state) do
    Logger.warning("Draft CI-wait alert emission failed: topic=#{topic} reason=#{inspect(reason)}")
    state
  end
end
