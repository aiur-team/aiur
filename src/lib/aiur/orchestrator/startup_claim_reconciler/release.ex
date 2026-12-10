defmodule Aiur.Orchestrator.StartupClaimReconciler.Release do
  @moduledoc false

  alias Aiur.AgentRunner.ReworkHandoffGuard
  alias Aiur.{Commands, Config, Issue, Signal, Tracker}
  alias Aiur.GitHub.{Client, Labels}
  alias Aiur.Orchestrator.{DispatchPolicy, ReworkGate, TicketTransition}
  alias Aiur.Orchestrator.StartupClaimReconciler.Observation
  alias Aiur.Tracker.QueueProvenance

  @spec run(Issue.t(), keyword()) :: {:ok, String.t()} | {:error, term()} | {:defer, term()}
  def run(issue, opts) do
    result =
      case Keyword.fetch(opts, :release_fun) do
        {:ok, release} -> release.(issue, opts)
        :error -> release(issue, opts)
      end

    case result do
      # Boot-time budget timeouts starve the ancestry read; it is missing evidence, not a verdict.
      {:error, :review_base_ancestry_unavailable = reason} ->
        {:defer, reason}

      # The label check after the write can be held too; that is still a wait, not a failed attempt.
      {:error, {:state_label_verification_failed, inner} = reason} ->
        if budget_hold?(inner), do: {:defer, reason}, else: result

      {:error, reason} ->
        if budget_hold?(reason), do: {:defer, reason}, else: result

      other ->
        other
    end
  end

  defp budget_hold?({:github, kind, _}) when kind in [:local_hold, :rate_limited], do: true
  defp budget_hold?({:aiur, :locally_held, _}), do: true
  defp budget_hold?({:github, :transport, %{reason: {:aiur, :locally_held, _}}}), do: true
  defp budget_hold?(_reason), do: false

  defp release(issue, opts) do
    opts = Keyword.put(opts, :released_issue, issue)

    with :ok <- check_declared_wait(issue, Keyword.get(opts, :writer, :startup_claim_reconciler), opts),
         {:ok, slug} <- target(issue, opts) do
      write_release(issue, lifecycle_state_name(body_gated_slug(issue, slug, opts), opts), opts)
    else
      {:error, reason} -> {:defer, reason}
    end
  end

  defp check_declared_wait(%Issue{tracker_identity: %{kind: :github}} = issue, :startup_claim_reconciler, opts) do
    read_commands = Keyword.get(opts, :blocked_ticket_ids_fun, &Commands.blocked_ticket_ids/0)
    hydrate = Keyword.get(opts, :blocked_by_hydrator, &Tracker.hydrate_blocked_by/1)

    with {:ok, blocked} <- read_commands.(),
         false <- DispatchPolicy.blocked_on_decision?(issue, blocked),
         {:ok, current} <- hydrate.(issue),
         false <- DispatchPolicy.issue_held_by_dependency?(current, DispatchPolicy.terminal_state_set()) do
      :ok
    else
      true -> {:error, :declared_wait}
      {:error, reason} -> {:error, {:declared_wait_unavailable, reason}}
    end
  end

  defp check_declared_wait(_issue, _writer, _opts), do: :ok

  defp write_release(issue, target, opts) do
    writer = Keyword.get(opts, :writer, :startup_claim_reconciler)
    update = Keyword.get(opts, :update_issue_state_fun, &guarded_update(&1, &2, &3, writer, opts))

    with true <- Observation.lease_free?(issue, opts),
         :ok <- update.(issue.identifier, target, issue.state) do
      preserve_queue_provenance(issue, target, writer, opts)
      comment(issue, target, Keyword.get(opts, :release_note, ""), opts)
      {:ok, target}
    else
      false ->
        {:defer, :workspace_owned}

      {:error, {:stale_review_base, _detail} = reason} ->
        if DispatchPolicy.state_slug(target) == "human-review" do
          # A real conflict cannot be handed to review. Route the orphan to
          # rework so it gets an owner instead of deferring forever.
          write_release(issue, lifecycle_state_name("rework", opts), opts)
        else
          {:error, reason}
        end

      {:error, _reason} = error ->
        error
    end
  end

  defp preserve_queue_provenance(
         %Issue{tracker_identity: %{kind: :github}, dispatch_authorization: :authorized, dispatch_authorization_source: source} = issue,
         "todo",
         :startup_claim_reconciler,
         opts
       )
       when is_binary(source) do
    if source == "daemon_label_applier" or String.starts_with?(source, "prior_daemon_triage:"),
      do: record_queue_provenance(issue, opts)
  end

  defp preserve_queue_provenance(_issue, _target, _writer, _opts), do: :ok

  defp record_queue_provenance(issue, opts) do
    prefix = Aiur.GitHub.Config.label_prefix()
    record = Keyword.get(opts, :record_queue_write, &QueueProvenance.record/2)

    case record.(issue.id, "#{prefix}:todo") do
      :ok -> :ok
      {:error, reason} -> alert_failed(issue, "orphan_release_provenance_failed", "Claim released, but dispatch authorization could not be recorded.", reason, opts)
    end
  end

  # A discovered ci-wait/human-review target passes the same PR body gate as an agent handback; a refused body goes
  # to rework so an owner fixes it. Only a caller passing `body_gate: :skip` (the approved, armed orphan) is exempt; a
  # forced target alone (duration-cap release of a mid-work worker) is gated.
  defp body_gated_slug(issue, slug, opts) when slug in ["ci-wait", "human-review"] do
    if Keyword.get(opts, :body_gate) == :skip do
      slug
    else
      case ReworkHandoffGuard.evidence_blockers(issue, slug, nil, opts) do
        :allow -> slug
        {:refused, _reason, _message} -> "rework"
      end
    end
  end

  defp body_gated_slug(_issue, slug, _opts), do: slug

  defp target(issue, opts) do
    case Keyword.get(opts, :forced_target) do
      target when is_binary(target) -> {:ok, target}
      nil -> discover_target(issue, opts)
    end
  end

  defp discover_target(issue, opts) do
    fetch =
      Keyword.get(opts, :open_pr_fetcher, &Aiur.CodeHost.fetch_open_pull_request_for_branch/1)

    case fetch.(issue.identifier) do
      {:ok, nil} -> {:ok, Keyword.get(opts, :no_pr_target, "todo")}
      {:ok, pr} when is_map(pr) -> pr_target(pr, opts)
      {:error, _reason} = error -> error
    end
  end

  defp pr_target(pr, opts) do
    fetch = Keyword.get(opts, :pr_fetcher, &Client.fetch_open_pull_request/1)

    case fetch.(Map.fetch!(pr, "number")) do
      {:ok, %{"draft" => true}} -> {:ok, "rework"}
      {:ok, %{} = current} -> mergeability_target(current, opts)
      {:ok, nil} -> {:error, :pull_request_changed}
      {:ok, _unknown} -> {:error, :mergeability_unknown}
      {:error, _reason} = error -> error
    end
  end

  defp mergeability_target(%{"mergeable" => false, "number" => number} = pr, opts) do
    fetch = Keyword.get(opts, :mergeability_fetcher, &Client.pull_request_mergeability/1)

    case fetch.(number) do
      {:ok, "CONFLICTING"} -> {:ok, "rework"}
      {:ok, "MERGEABLE"} -> review_target(pr, opts)
      {:ok, "UNKNOWN"} -> {:error, :mergeability_unknown}
      {:error, _reason} = error -> error
    end
  end

  defp mergeability_target(%{"mergeable" => true} = pr, opts), do: review_target(pr, opts)
  defp mergeability_target(_pr, _opts), do: {:error, :mergeability_unknown}

  defp review_target(pr, opts) do
    case ReworkGate.open_pull_request_rework_verdict(pr, opts) do
      {:ok, :rework} -> current_head_review_target(pr, opts)
      {:skip, :no_unresolved_review_threads} -> current_head_review_target(pr, opts)
      {:error, _reason} = error -> error
    end
  end

  # An unresolved thread can belong to a review on an older head. Startup
  # recovery uses the same current-head review rule as agent handoff.
  defp current_head_review_target(pr, opts) do
    case ReworkGate.post_agent_handoff_target(pr, "human-review", opts) do
      "ci-wait" -> approval_or_newer_rework(pr, opts)
      target -> {:ok, target}
    end
  end

  # A rework label written after the latest approval is newer evidence than that
  # approval, so a restart must not route the ticket back to ci-wait (#6108).
  defp approval_or_newer_rework(pr, opts) do
    fetch_reviews = Keyword.get(opts, :reviews_fetcher) || (&Aiur.CodeHost.fetch_classified_pr_reviews/1)
    read_timeline = Keyword.get(opts, :timeline_fun, &timeline/1)

    case read_timeline.(Keyword.fetch!(opts, :released_issue)) do
      {:ok, events} when is_list(events) ->
        {:ok, if(newer?(rework_labeled_at(events), latest_approval_at(fetch_reviews.(Map.fetch!(pr, "number")))), do: "rework", else: "ci-wait")}

      # A timeline GitHub will never serve is a decision, not a wait: keep the approval route.
      {:error, reason} when reason in [:resource_refused, :timeline_page_limit_exceeded] or (is_tuple(reason) and elem(reason, 0) == :timeline_truncated) ->
        {:ok, "ci-wait"}

      {:error, _reason} = error ->
        error

      _unexpected ->
        {:error, :rework_label_history_unavailable}
    end
  end

  # Unreadable reviews leave the approval time unknown, so any rework label outranks it.
  defp latest_approval_at({:ok, reviews}) when is_list(reviews) do
    reviews
    |> Enum.filter(&(&1[:authoritative] == true and &1["state"] == "APPROVED"))
    |> Enum.map(&parse_time(&1["submitted_at"]))
    |> Enum.reject(&is_nil/1)
    |> Enum.max(DateTime, fn -> nil end)
  end

  defp latest_approval_at(_unreadable), do: nil

  defp timeline(%Issue{tracker_identity: %{kind: :github}} = issue), do: Tracker.label_timeline(issue)
  defp timeline(_issue), do: {:ok, []}

  defp rework_labeled_at(events) do
    label = Aiur.GitHub.Config.label_prefix() <> ":rework"

    events
    |> Enum.filter(&((&1["event"] || &1["type"]) == "labeled" and String.downcase(get_in(&1, ["label", "name"]) || "") == label))
    |> Enum.map(&parse_time(&1["created_at"]))
    |> Enum.reject(&is_nil/1)
    |> Enum.max(DateTime, fn -> nil end)
  end

  defp newer?(nil, _approved_at), do: false
  # An approval with no readable time cannot outrank a rework label that has one.
  defp newer?(_labeled_at, nil), do: true
  defp newer?(labeled_at, approved_at), do: DateTime.compare(labeled_at, approved_at) == :gt

  defp parse_time(value) when is_binary(value) do
    case DateTime.from_iso8601(value) do
      {:ok, time, _offset} -> time
      _invalid -> nil
    end
  end

  defp parse_time(_value), do: nil

  defp guarded_update(identifier, target, expected, writer, opts) do
    write_opts = [writer: writer, expected_state: expected]
    # A later attempt must rebuild the replacement from a fresh issue body.
    write_opts = if writer == :startup_claim_reconciler, do: write_opts ++ [replace_orphan_claim: true, local_hold_max_waits: 0], else: write_opts
    TicketTransition.write_state(identifier, target, write_opts ++ Keyword.take(opts, [:request_fun]))
  end

  @spec released_issue(Issue.t(), String.t()) :: Issue.t()
  def released_issue(%Issue{tracker_identity: %{kind: :github}} = issue, target) do
    prefix = Aiur.GitHub.Config.label_prefix()
    {labels, status, category} = Labels.orphan_release_labels(issue.labels, prefix, target)
    %{issue | state: target, labels: Enum.map(labels, &String.downcase/1), state_labels: [target], lifecycle_status: status, lifecycle_category: category}
  end

  def released_issue(issue, target), do: %{issue | state: target, state_labels: [target]}

  defp lifecycle_state_name(slug, opts) do
    opts
    |> Keyword.get_lazy(:active_states, &Config.active_states/0)
    |> Enum.find(slug, &(DispatchPolicy.state_slug(&1) == slug))
  end

  defp comment(issue, target, note, opts) do
    post = Keyword.get(opts, :create_comment_fun, &Tracker.create_comment/2)
    body = Keyword.get(opts, :release_body, &orphan_release_body/1).(target) <> note

    case post.(issue.identifier, body) do
      :ok -> :ok
      {:error, reason} -> alert_failed(issue, "orphan_release_comment_failed", "Orphaned claim released, but its recovery comment failed.", reason, opts)
    end
  end

  defp orphan_release_body(target),
    do: "Released orphaned in-progress claim to #{target}: no live worker or workspace lease owned this ticket throughout the recovery grace period."

  defp alert_failed(issue, suffix, message, reason, opts) do
    emit = Keyword.get(opts, :emit_alert_fun, &Signal.alert/2)

    emit.("ticket.#{issue.identifier}.agent.attention.#{suffix}",
      issue: issue,
      message: message,
      reason: inspect(reason),
      needs_attention: true,
      central: true,
      durable: true
    )
  end
end
