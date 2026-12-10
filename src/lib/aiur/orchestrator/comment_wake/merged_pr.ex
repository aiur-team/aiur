defmodule Aiur.Orchestrator.CommentWake.MergedPr do
  @moduledoc "Merged PR target writes and terminal membership completion."

  require Logger

  alias Aiur.Alerts
  alias Aiur.Commands
  alias Aiur.GitHub.{Access, Config}
  alias Aiur.GitHub.Issues, as: GitHubIssues
  alias Aiur.Orchestrator.CommentWake.{MergeAudit, MergeCompletion, MergeFollowUp}
  alias Aiur.Orchestrator.CommentWake.ReferenceMergeBookkeeping
  alias Aiur.Orchestrator.Dispatcher
  alias Aiur.Orchestrator.MergeClosingEvidence
  alias Aiur.Orchestrator.MergedTicketReconciler
  alias Aiur.Orchestrator.MergedTicketReconciler.NonClosingMerge
  alias Aiur.Orchestrator.MergeStateWriter
  alias Aiur.Orchestrator.MergeTransition
  alias Aiur.Orchestrator.OptimisticLedger
  alias Aiur.Orchestrator.PushRouting
  alias Aiur.Orchestrator.State
  alias Aiur.Orchestrator.TrackerTasks
  alias Aiur.RecentMerge
  alias Aiur.Signal
  alias Aiur.TicketBranch

  @max_closing_refreshes 10

  @spec mark_pr_merged_issue_done(State.t(), String.t() | integer(), keyword()) :: State.t()
  def mark_pr_merged_issue_done(%State{} = state, identifier, opts \\ []) when is_list(opts) do
    if Aiur.Instance.skip?(identifier, nil, :merge_transition), do: state, else: mark_done(state, identifier, opts)
  end

  defp mark_done(state, identifier, opts) do
    Commands.notify_override_merge(identifier)
    if merged_pr_closes_ticket?(identifier, opts), do: OptimisticLedger.close(to_string(identifier), :merged, System.system_time(:millisecond))

    write_opts = Keyword.take(opts, [:tracker, :fetch_issue_states_fun, :related_issue_fetcher])
    update_issue_state_fun = Keyword.get(opts, :update_issue_state_fun, &MergeStateWriter.write_if_current(&1, &2, &3))

    merger_allowed_fun =
      Keyword.get(opts, :merger_allowed_fun, &Config.human_merger_allowed?/1)

    emit_alert_fun =
      Keyword.get(opts, :emit_alert_fun, &emit_merge_alert/2)

    resume_blockees_fun =
      Keyword.get(opts, :resume_blockees_fun, &PushRouting.maybe_resume_blockees_on_merged_ticket/2)

    merged_by_login = Keyword.get(opts, :merged_by_login)

    Logger.info("PR merge received: issue_identifier=#{identifier} merged_by=#{inspect(merged_by_login)}")

    entry = State.find_running_by_identifier(state.running, identifier)

    TrackerTasks.chain(
      state,
      {:merged_comment, identifier},
      fn ->
        write = fn id, target ->
          cross_branch = target != "done" and reference_merge?(identifier, opts) and not own_ticket_branch?(identifier, opts)
          write_with_options(update_issue_state_fun, id, target, Keyword.put(write_opts, :cross_branch_reference, cross_branch))
        end

        write_merged_issue_target({emit_alert_fun, identifier, merged_by_login, merger_allowed_fun, opts, write})
      end,
      fn current, result -> apply_merged_issue_target(current, result, entry, identifier, resume_blockees_fun, opts) end
    )
  end

  defp write_with_options(fun, id, target, opts) when is_function(fun, 3), do: fun.(id, target, opts)
  defp write_with_options(fun, id, target, _opts), do: fun.(id, target)

  # A PR can close more tickets than the one its branch names. GitHub closes
  # each of them, but only the branch ticket gets a store write from this path,
  # so a dependent of any other one would wait for the next open-issue poll to
  # see the close (#2714). Re-read up to `@max_closing_refreshes` of them so
  # their `:issue` records say closed. The reads are conditional (free when the
  # record is current) and run off the Orchestrator process: an epic PR closing
  # forty tickets must not stall polls and dispatch behind forty serial reads.
  # References past the cap are left to the open-issue poll, which releases
  # their dependents on the next tick for one `blocked_by` read each.
  defp refresh_other_closed_issues(identifier, opts) do
    case Keyword.get(opts, :pr_body) do
      body when is_binary(body) and body != "" ->
        refresh_fun = Keyword.get(opts, :refresh_issue_fun, &refresh_issue_record/1)

        body
        |> RecentMerge.closing_issue_identifiers_in_body(merge_repository(opts))
        |> Enum.uniq()
        |> Enum.reject(&(&1 == to_string(identifier)))
        |> Enum.take(@max_closing_refreshes)
        |> start_closing_refreshes(refresh_fun)

      _no_body ->
        :ok
    end
  end

  defp start_closing_refreshes([], _refresh_fun), do: :ok

  defp start_closing_refreshes(identifiers, refresh_fun) do
    case Task.Supervisor.start_child(Aiur.TaskSupervisor, fn -> Enum.each(identifiers, refresh_fun) end) do
      {:ok, _pid} -> :ok
      {:error, reason} -> Logger.info("PR merge closing-issue refresh not started: #{inspect(reason)}")
    end

    :ok
  catch
    # No task supervisor: skip. The open-issue poll still carries the close.
    :exit, reason ->
      Logger.info("PR merge closing-issue refresh not started: #{inspect(reason)}")
      :ok
  end

  defp refresh_issue_record(identifier) do
    if Dispatcher.github_tracker_kind?() do
      case GitHubIssues.fetch_issue_raw_conditional(identifier, revalidate: true) do
        {:ok, _body, _freshness} ->
          :ok

        {:error, reason} ->
          Logger.info("PR merge could not refresh closed issue ##{identifier}: #{inspect(reason)}")
      end
    end

    :ok
  end

  # Reuse the reconciler's target when available; the webhook computes one only
  # after checking the closing keyword and remaining open PRs.
  @spec merged_issue_target_state(String.t() | integer(), keyword()) :: String.t() | :unchanged | :related_reference | {:error, term()}
  def merged_issue_target_state(identifier, opts) do
    case Keyword.get(opts, :target_state) do
      target when target in ["done", "todo", "rework", "ci-wait", "human-review", :unchanged] ->
        target

      _other ->
        computed_merged_issue_target_state(identifier, resolve_closing_evidence(identifier, opts))
    end
  end

  defp computed_merged_issue_target_state(identifier, opts) do
    if merged_pr_closes_ticket?(identifier, opts) do
      case MergedTicketReconciler.merged_ticket_target(identifier, opts) do
        {:ok, target} -> target
        {:error, _reason} = error -> error
      end
    else
      cond do
        NonClosingMerge.explicit_reference?(to_string(identifier), [opts[:pr_body] | opts[:commit_messages] || []], merge_repository(opts)) ->
          reference_target(identifier, opts)

        to_string(identifier) in merge_linked_identifiers(opts) ->
          :related_reference

        own_ticket_branch?(identifier, opts) ->
          :unchanged

        true ->
          "human-review"
      end
    end
  end

  defp reference_target(identifier, opts) do
    case NonClosingMerge.target(identifier, opts) do
      {:ok, "todo"} -> "todo"
      {:ok, sibling_target} -> if own_ticket_branch?(identifier, opts), do: sibling_target, else: :related_reference
      error -> error
    end
  end

  @doc false
  @spec resolve_closing_evidence(String.t() | integer(), keyword()) :: keyword()
  def resolve_closing_evidence(identifier, opts) do
    with true <- own_ticket_branch?(identifier, opts) and is_integer(opts[:pr_number]) and not Keyword.has_key?(opts, :closing_issue_ids),
         repository <- merge_repository(opts),
         true <- MergeClosingEvidence.lookup_needed?(to_string(identifier), opts[:pr_body], repository) do
      case MergeClosingEvidence.fetch(repository, opts[:pr_number], opts) do
        {:ok, body, ids} -> Keyword.merge(opts, pr_body: body, closing_issue_ids: ids)
        {:error, _reason} -> Keyword.put(opts, :closing_issue_ids, [])
      end
    else
      false -> opts
    end
  end

  defp own_ticket_branch?(identifier, opts) do
    identifier = to_string(identifier)

    case Keyword.get(opts, :head_ref) do
      ref when is_binary(ref) ->
        TicketBranch.ticket_id(ref) == identifier

      _ ->
        case Keyword.get(opts, :ticket_id) do
          ticket_id when is_binary(ticket_id) or is_integer(ticket_id) -> to_string(ticket_id) == identifier
          _ -> false
        end
    end
  end

  # The branch identifies the ticket. Only a closing keyword in the PR body
  # or a GitHub closing issue reference completes an own-branch merge.
  # Absent evidence leaves the ticket open for the reconciler to retry.
  defp merged_pr_closes_ticket?(identifier, opts) do
    identifier = to_string(identifier)

    cond do
      identifier in Keyword.get(opts, :closing_issue_ids, []) -> true
      own_ticket_branch?(identifier, opts) -> identifier in body_closing_identifiers(opts)
      true -> identifier in merge_closing_identifiers(opts)
    end
  end

  defp merge_linked_identifiers(opts) do
    RecentMerge.linked_issue_identifiers(
      struct(RecentMerge,
        summary: Keyword.get(opts, :pr_body),
        repository: merge_repository(opts),
        commit_messages: Keyword.get(opts, :commit_messages, [])
      )
    )
  end

  defp merge_closing_identifiers(opts) do
    body_ids = body_closing_identifiers(opts)
    commit_ids = Enum.flat_map(Keyword.get(opts, :commit_messages, []), &RecentMerge.closing_issue_identifiers_in_body(&1, merge_repository(opts)))
    Enum.uniq(body_ids ++ commit_ids)
  end

  defp body_closing_identifiers(opts), do: RecentMerge.closing_issue_identifiers_in_body(opts[:pr_body], merge_repository(opts))

  defp merge_repository(opts) do
    repo_fun = Keyword.get(opts, :repo_fun, &Config.repo/0)

    opts[:repository] || repo_fun.()
  rescue
    error ->
      # A repository lookup is not worth failing a merge route over: without it
      # only `owner/repo#N` references are dropped, and a bare `#N` — what every
      # Aiur PR description carries — still closes normally.
      Logger.warning("PR merge repository lookup failed; qualified closing references ignored: #{inspect(error)}")

      nil
  end

  defp emit_merge_alert(name, opts) do
    {message, alert_opts} = Keyword.pop!(opts, :message)
    Signal.agent_alert(name, message, Keyword.put(alert_opts, :event_source, :system))
  end

  defp emit_merge_terminal_write_failed_alert(identifier, target, reason) do
    target = if is_binary(target), do: target, else: "unavailable"
    reason = MergeTransition.reason_name(reason)

    Signal.agent_alert(
      "ticket.#{identifier}.agent.attention.merge_terminal_write_failed",
      "Merged PR could not transition ticket #{identifier} to #{target} (#{reason}).",
      issue: identifier,
      reason: "The merge transition failed (#{reason}); check the ticket's current state and labels.",
      needs_attention: true,
      severity: "warning",
      central: true
    )
  end

  defp write_merged_issue_target({emit_alert_fun, identifier, merged_by_login, merger_allowed_fun, opts, update_issue_state_fun}) do
    opts = resolve_closing_evidence(identifier, opts)

    if merged_pr_closes_ticket?(identifier, opts),
      do: OptimisticLedger.close(to_string(identifier), :merged, System.system_time(:millisecond))

    target =
      Access.with_transient_retry(
        fn -> merged_issue_target_state(identifier, opts) end,
        Access.transient_retry_opts(opts)
      )

    {target, result} = write_target(target, identifier, opts, update_issue_state_fun, emit_alert_fun)
    result = finish_target_write(target, result, identifier, opts, emit_alert_fun)

    unless opts[:recent_merge] && is_nil(merged_by_login) do
      MergeAudit.audit_merge_transition(result, identifier, merged_by_login, opts, merger_allowed_fun, emit_alert_fun)
    end

    refresh_other_closed_issues(identifier, opts)

    {target, result}
  end

  defp write_target(target, identifier, opts, update_issue_state_fun, emit_alert_fun) do
    case target do
      {:error, _reason} = error ->
        {fallback_merge_target(identifier, opts), error}

      :related_reference ->
        {:related_reference, ReferenceMergeBookkeeping.write(identifier, Keyword.put(opts, :clear_reference_queue_label, false), emit_alert_fun)}

      :unchanged ->
        # The merge event is deduplicated across webhook and firehose delivery.
        emit_alert_fun.("ticket.#{identifier}.agent.attention.merge_closing_evidence_missing",
          message: "PR ##{opts[:pr_number] || "?"} merged without confirmed closing evidence for ticket ##{identifier}.",
          issue: to_string(identifier),
          reason: "Check the merged PR and decide whether this ticket is complete.",
          needs_attention: true,
          central: true
        )

        {:unchanged, :ok}

      target ->
        target
        |> then(&MergeTransition.write_terminal_target(&1, identifier, update_issue_state_fun, opts))
        |> then(&MergeTransition.normalize({target, &1}))
    end
  end

  defp finish_target_write("done", result, identifier, _opts, _emit_alert_fun),
    do: Alerts.StaleNotClosed.resolve_on_ok(result, identifier)

  defp finish_target_write(target, :ok, identifier, opts, emit_alert_fun) when target in ["todo", "rework", "ci-wait", "human-review"] do
    if reference_merge?(identifier, opts), do: ReferenceMergeBookkeeping.write(identifier, opts, emit_alert_fun)
    :ok
  end

  defp finish_target_write(_target, result, _identifier, _opts, _emit_alert_fun), do: result

  defp reference_merge?(identifier, opts),
    do: not merged_pr_closes_ticket?(identifier, opts) and to_string(identifier) in merge_linked_identifiers(opts)

  defp fallback_merge_target(identifier, opts) do
    if merged_pr_closes_ticket?(identifier, opts), do: "done", else: "unavailable"
  end

  defp apply_merged_issue_target(current, outcome, entry, identifier, resume_blockees_fun, opts) do
    case MergeTransition.normalize(outcome) do
      {"done", :ok} ->
        current = MergeFollowUp.schedule(current, identifier, entry, opts)

        if same_merge_attempt?(State.find_running_by_identifier(current.running, identifier), entry) do
          current
          |> MergeCompletion.apply(identifier, opts)
          |> resume_blockees_fun.(to_string(identifier))
        else
          current
        end

      {target, :ok} when target in [:unchanged, :related_reference, "todo", "rework", "ci-wait", "human-review"] ->
        current

      {_target, :skipped} ->
        current

      {target, {:error, reason}} ->
        Logger.warning("PR merge transition deferred: issue_identifier=#{identifier} reason=#{MergeTransition.reason_name(reason)}")

        emit_merge_terminal_write_failed_alert(identifier, target, reason)
        current

      {:error, reason} ->
        emit_merge_terminal_write_failed_alert(identifier, "unavailable", reason)
        current
    end
  end

  # A resume acknowledgement or tracker refresh can update the same worker
  # while the final write is in flight. Only a replacement fences off teardown.
  defp same_merge_attempt?(current, expected) when is_map(current) and is_map(expected) do
    fields = [:pid, :ref, :telemetry_attempt_id]
    Map.take(current, fields) == Map.take(expected, fields)
  end

  defp same_merge_attempt?(current, expected), do: is_nil(current) and is_nil(expected)
end
