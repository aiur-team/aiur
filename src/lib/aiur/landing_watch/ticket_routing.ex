defmodule Aiur.LandingWatch.TicketRouting do
  @moduledoc false
  require Logger

  alias Aiur.Alerts
  alias Aiur.GitHub.Access
  alias Aiur.LandingWatch.Classifier
  alias Aiur.LandingWatch.{GreenPolicy, HeldApproval, Journal, QueueAdmission, TicketLookup}
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.PrMerge.Queue
  alias Aiur.TicketBranch

  @spec rework(map(), [map()], keyword()) :: term()
  def rework(observation, failures, opts), do: route_rework(observation, failures, opts)

  @spec emit_landing_state_attention(map(), keyword()) :: :ok
  def emit_landing_state_attention(observation, opts) do
    issue = TicketBranch.ticket_id(get_in(observation.rest || %{}, ["head", "ref"]))
    emitter = Keyword.get(opts, :alert_emitter, &Alerts.emit_system/2)
    message = "Landing state for approved PR ##{observation.number} could not be confirmed; rework routing was held."

    emitter.("system.pr.landing.state_unavailable",
      central: true,
      durable: true,
      needs_attention: true,
      issue: issue,
      message: message,
      reason: message
    )

    :ok
  end

  @spec handle_person_cancel(map(), [map()], keyword()) :: term()
  def handle_person_cancel(observation, runs, opts) do
    issue = TicketBranch.ticket_id(get_in(observation.rest || %{}, ["head", "ref"]))

    if is_binary(issue),
      do: emit_cancel_alerts(observation, issue, runs, opts),
      else: :ok
  end

  defp emit_cancel_alerts(observation, issue, runs, opts) do
    runs
    |> Enum.filter(&(&1["conclusion"] == "cancelled"))
    |> Enum.reduce(:ok, fn run, result -> alert_after_previous(observation, issue, run, opts, result) end)
  end

  defp alert_after_previous(observation, issue, run, opts, :ok),
    do: emit_cancel_alert(observation, issue, run, opts)

  defp alert_after_previous(_observation, _issue, _run, _opts, result), do: result

  defp emit_cancel_alert(observation, issue, run, opts) do
    message = "Approved PR ##{observation.number} has a person-cancelled CI run with no newer run; rerun was skipped."
    marker = "person-cancelled-#{run["run_id"] || run["id"]}"
    topic = "ticket.#{issue}.pr.ci_recovery.rerun_skipped"
    Aiur.LandingWatch.emit_once(observation, marker, topic, message, "cancelled_run", true, opts)
  end

  @spec eligibility(map(), keyword()) :: term()
  def eligibility(observation, opts) do
    cond do
      is_map(observation.merge_queue_entry) or is_map(observation.auto_merge_request) ->
        :ok

      observation.draft? != false ->
        :ok

      not (GreenPolicy.enabled?(opts) or observation.review_decision == "APPROVED") ->
        :ok

      not (GreenPolicy.enabled?(opts) or Classifier.approved_at_head?(observation.raw)) ->
        :ok

      true ->
        GreenPolicy.queue(observation, opts, &land_unless_ticket_active/2)
    end
  end

  # A ticket back in rework or with a running agent owns its PR; an Executor dequeue must stick (#4772).
  defp land_unless_ticket_active(observation, opts) do
    case TicketLookup.fetch(observation, opts) do
      {:ok, issue, _state, _paused?, true} ->
        HeldApproval.attention(observation, issue, opts)

      {:ok, _issue, "human-review", _paused?, _held?} ->
        if GreenPolicy.enabled?(opts),
          do: :ok,
          else: revalidate_attribution_and_enqueue(observation, opts)

      {:ok, _issue, state, _paused?, _held?}
      when state in ["rework", "in-progress", "todo", "foreign", "error"] ->
        :ok

      {:ok, _issue, _state, _paused?, _held?} ->
        revalidate_attribution_and_enqueue(observation, opts)

      {:error, :pull_request_not_linked_to_ticket_branch} ->
        revalidate_attribution_and_enqueue(observation, opts)

      {:error, _} = error ->
        error
    end
  end

  defp revalidate_attribution_and_enqueue(observation, opts),
    do: QueueAdmission.run(observation, opts, &maybe_enqueue/2, &route_rework/3)

  defp maybe_enqueue(%{merge_queue_entry: entry}, _opts) when is_map(entry), do: :ok
  defp maybe_enqueue(%{auto_merge_request: request}, _opts) when is_map(request), do: :ok

  defp maybe_enqueue(%{node_id: id, head: head} = observation, opts)
       when is_binary(id) and is_binary(head) do
    enqueue = Keyword.get(opts, :enqueue_fun, &enqueue_pull_request/1)

    case enqueue.(observation) do
      {:ok, entry} when is_binary(entry) ->
        Journal.mark_landed(observation.number, head, entry, opts)

      {:error, reason} ->
        {:error, reason}

      _ ->
        {:error, :enqueue_not_confirmed}
    end
  end

  defp maybe_enqueue(_observation, _opts), do: {:error, :missing_pull_request_identity}

  defp enqueue_pull_request(observation) do
    api = fn "post", "graphql", %{query: query, variables: variables} ->
      with {:ok, token} <- Access.require_token([]),
           do: Access.github_graphql(&Access.default_request_fun/1, token, query, variables, caller: "landing_watch_enqueue")
    end

    Queue.enqueue(api, %{node_id: observation.node_id, head: observation.head})
  end

  defp route_rework(observation, failures, opts) do
    case Keyword.get(opts, :rework_fun) do
      writer when is_function(writer, 3) ->
        writer.(observation, failures, opts)

      _ ->
        case transition_rework(observation, failures, opts) do
          {:error, :pull_request_not_linked_to_ticket_branch} ->
            log_unlinked_head_once(observation, opts)
            not_routed(opts)

          result ->
            result
        end
    end
  end

  defp log_unlinked_head_once(observation, opts) do
    case Journal.claim_alert(
           observation.number,
           observation.head,
           "unlinked-rework-skipped",
           opts
         ) do
      {:ok, :new} ->
        Logger.debug("landing watcher skipped rework routing for unlinked PR ##{observation.number} head #{observation.head}")

      _ ->
        :ok
    end
  end

  defp transition_rework(observation, failures, opts) do
    case TicketLookup.fetch(observation, opts) do
      {:ok, issue, state, paused?, _held?} when state in ["human-review", "ci-wait", "merging"] ->
        transition =
          Keyword.get(opts, :transition_fun, fn identifier, target, options ->
            TicketTransition.write_state(identifier, target, options)
          end)

        case transition.(issue, "rework", writer: :landing_watch, expected_state: state) do
          :ok ->
            opts = Keyword.put(opts, :conflict_ticket_paused?, paused?)
            emit_rework_alert(observation, failures, issue, opts)

          {:error, reason} ->
            {:error, reason}

          _ ->
            {:error, :ticket_rework_transition_unconfirmed}
        end

      {:ok, issue, "rework", paused?, _held?} ->
        if Keyword.get(opts, :conflict_rework_claim) == :new do
          :conflict_already_rework
        else
          Keyword.get(opts, :after_rework, fn _issue, _paused? -> :ok end).(issue, paused?)
        end

      {:ok, _issue, _state, _paused?, _held?} ->
        not_routed(opts)

      {:error, reason} ->
        {:error, reason}
    end
  end

  # A conflict route that moved nothing must release its claim (#4729).
  defp not_routed(opts),
    do: if(Keyword.has_key?(opts, :conflict_rework_claim), do: :conflict_not_routed, else: :ok)

  defp emit_rework_alert(observation, failures, issue, opts) do
    run_link = Keyword.get(opts, :run_url)
    evidence = Enum.map_join(failures, "; ", &failure_text/1)
    evidence = if is_binary(run_link), do: evidence <> " (#{run_link})", else: evidence
    message = "Approved PR ##{observation.number} moved ticket ##{issue} to rework: " <> evidence
    emitter = Keyword.get(opts, :alert_emitter, &Alerts.emit_system/2)

    emitter.("system.pr.landing.rework",
      central: true,
      needs_attention: false,
      message: message,
      reason: message
    )

    Keyword.get(opts, :after_rework, fn _issue, _paused? -> :ok end).(
      issue,
      Keyword.get(opts, :conflict_ticket_paused?, false)
    )
  end

  defp failure_text(%{name: name, excerpt: excerpt}) when is_binary(excerpt) and excerpt != "",
    do: "#{name}: #{excerpt}"

  defp failure_text(%{name: name}), do: to_string(name)
  defp failure_text(value), do: inspect(value)
end
