defmodule Aiur.Orchestrator.Reconciler.BeforeRunRetry do
  @moduledoc """
  Retries a `before_run_failure` pause with backoff, without ever giving up.

  The parked runner is still alive, so a retry is a resume signal that makes it
  run the preflight again. Each reported failure schedules the next retry; the
  third raises one attention (#8817).
  """

  require Logger

  alias Aiur.{Issue, Signal}
  alias Aiur.Orchestrator.{PauseGuard, State, StatusReason, TicketTransition}
  alias Aiur.Orchestrator.Reconciler.PreflightBlock

  @delays_ms [:timer.minutes(2), :timer.minutes(10), :timer.minutes(30)]
  @slow_delay_ms :timer.hours(1)
  @alert_after_failures 3
  # A due retry that cannot be delivered (no free slot) must not stay silent.
  @alert_after_blocked_ms :timer.minutes(30)

  @doc "Books one failure the runner reported with its pause and schedules the retry."
  @spec record(map(), atom(), map(), integer()) :: map()
  def record(entry, status, payload, now_ms \\ now_ms())

  # A deterministic failure skips the backoff ladder: one Command, one comment
  # and a GitHub marker, then it waits for its inputs to change (#8828).
  def record(entry, :paused, %{failure: %{deterministic: true} = failure}, _now_ms) do
    previous = Map.get(entry, :before_run_retry, %{})
    skill_paths = PreflightBlock.skill_paths(entry)

    retry = %{
      failures: Map.get(previous, :failures, 0) + 1,
      step: failure.step,
      exit_status: failure.exit_status,
      output_tail: failure.output_tail,
      retry_at_ms: nil,
      deterministic: true,
      skill_paths: skill_paths,
      fingerprint: PreflightBlock.fingerprint(entry, skill_paths),
      alerted?: Map.get(previous, :alerted?, false),
      command_id: Map.get(previous, :command_id),
      command_answered?: Map.get(previous, :command_answered?, false)
    }

    Logger.warning("orchestrator.before_run_failure issue_identifier=#{Map.get(entry, :identifier)} step=#{failure.step} deterministic=true failures=#{retry.failures}")
    Map.put(entry, :before_run_retry, if(retry.alerted?, do: retry, else: PreflightBlock.announce(entry, retry)))
  end

  def record(entry, :paused, %{failure: %{step: step, exit_status: exit_status, output_tail: tail}}, now_ms) do
    previous = Map.get(entry, :before_run_retry, %{})
    failures = Map.get(previous, :failures, 0) + 1
    delay = delay_ms(failures)

    retry = %{
      failures: failures,
      step: step,
      exit_status: exit_status,
      output_tail: tail,
      retry_at_ms: now_ms + delay,
      alerted?: Map.get(previous, :alerted?, false)
    }

    Logger.warning(
      "orchestrator.before_run_failure issue_identifier=#{Map.get(entry, :identifier)} step=#{step} " <>
        "exit_status=#{inspect(exit_status)} failures=#{failures} retry_in_ms=#{delay}"
    )

    retry = if failures >= @alert_after_failures, do: alert_once(entry, retry), else: retry
    Map.put(entry, :before_run_retry, retry)
  end

  def record(%{before_run_retry: retry} = entry, :working, %{preflight: :passed}, _now_ms) do
    if retry[:deterministic] == true and retry.alerted?, do: PreflightBlock.clear(entry, retry)
    if retry.alerted?, do: resolve(entry)
    Map.delete(entry, :before_run_retry)
  end

  # A later, unrelated pause would otherwise inherit this reason and be retried.
  def record(%{paused_reason: :before_run_failure} = entry, :working, _payload, _now_ms), do: Map.delete(entry, :paused_reason)

  def record(entry, _status, _payload, _now_ms), do: entry

  @doc "Resumes the paused runner once its retry is due."
  @spec resume(State.t(), map(), Issue.t(), integer()) :: State.t()
  def resume(%State{} = state, running_entry, %Issue{} = issue, now_ms \\ now_ms()) do
    entry = Map.put(running_entry, :issue, issue)
    state = %{state | running: Map.put(state.running, issue.id, entry)}

    retry = Map.get(entry, :before_run_retry, %{})

    due? =
      if retry[:deterministic],
        do: PreflightBlock.inputs_changed?(entry, retry),
        else: now_ms >= Map.get(retry, :retry_at_ms, now_ms)

    if due? and not PauseGuard.paused?(state),
      do: deliver(state, entry, issue, now_ms),
      else: state
  end

  @doc "The status-row reason for a paused entry that has a recorded failure."
  @spec status_reason(map(), integer()) :: StatusReason.t() | nil
  def status_reason(entry, now_ms \\ now_ms())

  def status_reason(%{paused_reason: :before_run_failure, before_run_retry: %{deterministic: true} = retry}, _now_ms),
    do: {:preflight_blocked, retry.step, retry.exit_status, retry.output_tail}

  def status_reason(%{paused_reason: :before_run_failure, before_run_retry: retry}, now_ms) do
    {:before_run_retry, retry.step, retry.exit_status, retry.failures, max(retry.retry_at_ms - now_ms, 0), Map.get(retry, :blocked)}
  end

  def status_reason(_entry, _now_ms), do: nil

  defp deliver(state, entry, issue, now_ms) do
    case TicketTransition.apply_effect(state, {:resume_paused, entry, false}) do
      {{:ok, :resumed}, next_state} ->
        update_retry(next_state, issue.id, &hold_after_resume(&1, &2, now_ms))

      {{:error, reason}, next_state} ->
        Logger.info("before_run_failure resume deferred: #{State.issue_context(issue)} reason=#{inspect(reason)}")

        update_retry(next_state, issue.id, &defer(&1, &2, reason, now_ms))
    end
  end

  # Holds off a resend until the runner reports back.
  defp hold_after_resume(entry, %{deterministic: true} = retry, _now_ms),
    do: Map.merge(retry, %{fingerprint: PreflightBlock.fingerprint(entry, Map.get(retry, :skill_paths, [])), command_answered?: PreflightBlock.answered?(retry)})

  defp hold_after_resume(_entry, retry, now_ms) do
    retry
    |> Map.drop([:blocked, :blocked_since_ms])
    |> Map.put(:retry_at_ms, now_ms + delay_ms(Map.get(retry, :failures, 1)))
  end

  defp defer(entry, retry, reason, now_ms) do
    since = Map.get(retry, :blocked_since_ms, now_ms)
    retry = Map.merge(retry, %{blocked: reason, blocked_since_ms: since})

    if now_ms - since >= @alert_after_blocked_ms, do: alert_once(entry, retry), else: retry
  end

  # An entry without a recorded failure has nothing to keep the schedule on yet.
  defp update_retry(state, issue_id, fun) do
    case Map.get(state.running, issue_id) do
      %{} = entry ->
        retry = Map.get(entry, :before_run_retry, %{failures: 1, step: "before_run", exit_status: nil, output_tail: "", retry_at_ms: 0, alerted?: false})
        %{state | running: Map.put(state.running, issue_id, Map.put(entry, :before_run_retry, fun.(entry, retry)))}

      nil ->
        state
    end
  end

  defp alert_once(_entry, %{alerted?: true} = retry), do: retry

  defp alert_once(entry, retry) do
    identifier = Map.get(entry, :identifier)
    exit_status = if retry.exit_status, do: " exit status #{retry.exit_status}", else: ""
    blocked = if retry[:blocked], do: " The retry cannot start: #{inspect(retry.blocked)}.", else: ""
    tail = if retry.output_tail == "", do: "", else: " Output tail: #{retry.output_tail}"

    message =
      "Preflight (before_run) keeps #{identifier} paused: step #{retry.step}#{exit_status}, " <>
        "#{retry.failures} failure(s). Aiur keeps retrying, up to hourly.#{blocked}#{tail}"

    Signal.agent_alert("ticket.#{identifier}.agent.attention.before_run_resume_exhausted", message,
      issue: identifier,
      workspace: Map.get(entry, :workspace_path),
      worker_host: Map.get(entry, :worker_host),
      reason: message,
      needs_attention: true,
      severity: "warning",
      central: true
    )

    %{retry | alerted?: true}
  end

  defp resolve(entry) do
    identifier = Map.get(entry, :identifier)

    Signal.agent_alert("ticket.#{identifier}.agent.attention.before_run_resume_exhausted.resolved", "Preflight (before_run) passed for #{identifier}.",
      issue: identifier,
      workspace: Map.get(entry, :workspace_path),
      worker_host: Map.get(entry, :worker_host),
      reason: "Preflight passed on retry.",
      needs_attention: false,
      severity: "info",
      central: true
    )
  end

  defp delay_ms(failures), do: Enum.at(@delays_ms, failures - 1, @slow_delay_ms)

  defp now_ms, do: System.monotonic_time(:millisecond)
end
