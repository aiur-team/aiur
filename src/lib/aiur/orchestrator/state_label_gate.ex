defmodule Aiur.Orchestrator.StateLabelGate do
  @moduledoc """
  Advisory dispatch preflight for the workflow state labels (#2639).

  A GitHub repo with no `<prefix>:<state>` labels cannot dispatch anything, and
  without this check the daemon polls it forever as "no work". Like CI
  readiness it never holds dispatch. One label scan runs off the orchestrator
  on the first dispatch cycle; while labels are missing (or listing keeps
  failing) it re-checks every 5 minutes so the alert
  resolves itself once the labels exist, then never spends another request.

  `State.state_label_preflight.signature` remembers what was last alerted:

    * `"missing:<sorted labels>"` - the missing-labels alert is open
    * `"error:<reason>"` - one failure seen, not alerted yet
    * `"failed:<reason>"` - a failure repeated; its alert is open

  After a restart the signature is nil, so resolution also consults the
  attention snapshot, like `clear_tracker_preflight_alert/1`.
  """

  require Logger

  alias Aiur.Config
  alias Aiur.GitHub.StateLabelPreflight
  alias Aiur.Orchestrator.IssueSync.AttentionSnapshot
  alias Aiur.Orchestrator.State
  alias Aiur.Signal

  @retry_ms 300_000
  @missing_topic "system.tracker.state_labels_missing"
  @failed_topic "system.tracker.state_label_preflight_failed"

  @doc "Starts the scan on the initial dispatch cycle, or when a scheduled re-check is due."
  @spec maybe_check(State.t()) :: State.t()
  def maybe_check(%State{state_label_preflight: preflight} = state) do
    cond do
      preflight.checked -> state
      is_pid(preflight.pid) and Process.alive?(preflight.pid) -> state
      is_integer(preflight.retry_at_ms) and preflight.retry_at_ms > System.monotonic_time(:millisecond) -> state
      is_integer(preflight.retry_at_ms) or state.initial_dispatch_cycle -> start_check(state, Config.tracker_kind(), StateLabelPreflight.check_fun())
      true -> state
    end
  end

  @doc false
  @spec start_check(State.t(), String.t() | nil, function()) :: State.t()
  def start_check(state, "github", check_fun) do
    parent = self()
    token = make_ref()

    case Task.Supervisor.start_child(Aiur.TaskSupervisor, fn ->
           send(parent, {:state_label_preflight_result, token, check_fun.()})
         end) do
      {:ok, pid} ->
        update(state, pid: pid, token: token, retry_at_ms: System.monotonic_time(:millisecond) + @retry_ms)

      {:error, reason} ->
        record(state, {:error, reason}, &Signal.alert/2, &AttentionSnapshot.active_system_attention?/1)
    end
  end

  def start_check(state, _kind, _check_fun), do: update(state, checked: true)

  @doc "Applies the asynchronous scan result the orchestrator received."
  @spec handle_result(State.t(), reference(), {:ok, StateLabelPreflight.result()} | {:error, term()}) :: State.t()
  def handle_result(%State{state_label_preflight: %{token: token}} = state, token, result) when is_reference(token) do
    state
    |> update(pid: nil, token: nil)
    |> record(result, &Signal.alert/2, &AttentionSnapshot.active_system_attention?/1)
  end

  def handle_result(state, _token, _result), do: state

  @doc false
  @spec record(State.t(), {:ok, StateLabelPreflight.result()} | {:error, term()}, function(), function()) :: State.t()
  def record(state, {:ok, %{missing: []}}, emit_fun, active_fun) do
    resolve(state, @missing_topic, "missing:", emit_fun, active_fun, "Workflow state labels are present", "The missing workflow state labels now exist; tickets can be labelled into the workflow.")

    resolve(state, @failed_topic, "failed:", emit_fun, active_fun, "Workflow state-label preflight recovered", "The repository labels could be listed again and every workflow state label is present.")

    update(state, checked: true, retry_at_ms: nil, signature: nil)
  end

  def record(state, {:ok, %{missing: missing} = result}, emit_fun, active_fun) do
    signature = "missing:" <> (missing |> Enum.sort() |> Enum.join(","))

    if signature != state.state_label_preflight.signature do
      resolve(state, @failed_topic, "failed:", emit_fun, active_fun, "Workflow state-label preflight recovered", "The repository labels could be listed again.")

      emit_fun.(@missing_topic,
        message: "Repository is missing workflow state labels; nothing can be dispatched",
        reason: StateLabelPreflight.format_missing(result),
        needs_attention: true,
        severity: "warning"
      )
    end

    schedule_retry(state, signature)
  end

  # One failed list call is usually transient, so it only logs. A failure on
  # the next check too is the silent shape #2639 is about: alert once.
  def record(state, {:error, reason}, emit_fun, _active_fun) do
    detail = inspect(reason)
    Logger.warning("Workflow state-label preflight could not list repository labels; retrying later: #{detail}")

    case state.state_label_preflight.signature do
      "failed:" <> _alerted ->
        schedule_retry(state, "failed:" <> detail)

      "error:" <> _previous ->
        emit_fun.(@failed_topic,
          message: "Workflow state-label preflight keeps failing; labels are unverified",
          reason:
            "Listing the repository labels failed on consecutive checks (latest: #{detail}), so aiur cannot confirm the workflow " <>
              "state labels exist. If the repo has none, nothing can be dispatched. Check GITHUB_TOKEN access to the repository labels.",
          needs_attention: true,
          severity: "warning"
        )

        schedule_retry(state, "failed:" <> detail)

      _other ->
        schedule_retry(state, "error:" <> detail)
    end
  end

  defp schedule_retry(state, signature),
    do: update(state, signature: signature, retry_at_ms: System.monotonic_time(:millisecond) + @retry_ms)

  defp resolve(state, topic, prefix, emit_fun, active_fun, message, reason) do
    signature = state.state_label_preflight.signature

    if active_fun.(topic) or (is_binary(signature) and String.starts_with?(signature, prefix)) do
      emit_fun.(topic <> ".resolved", message: message, reason: reason, needs_attention: false, severity: "info")
    end

    :ok
  end

  defp update(state, changes), do: %{state | state_label_preflight: Map.merge(state.state_label_preflight, Map.new(changes))}
end
