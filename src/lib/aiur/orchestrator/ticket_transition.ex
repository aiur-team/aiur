defmodule Aiur.Orchestrator.TicketTransition do
  @moduledoc """
  Owns ticket state and marker writes, with caller attribution and outcome evidence.

  The tracker label is authoritative: repeated writes retain adapter semantics.
  GitHub state writes retry local budget holds at the request boundary.
  Errors are returned unchanged. Transport/deadline failures have unknown outcomes.
  `tracker:` names the facade-shaped module to call (default `Aiur.Tracker`); the
  build queue passes its injected tracker so its writes are attributed here too.
  """

  require Logger
  alias Aiur.GitHub.{Config, Labels, StatePolicy}
  alias Aiur.{Issue, Orchestrator, Signal, Tracker}
  alias Aiur.LandingWatch.{AgentReviewArmRetry, Journal, WorkerHandoff}
  alias Aiur.Orchestrator.{AgentTeardown, CiLifecycle, Effect, HumanReview, PauseResume, RetryEngine, State}
  alias Aiur.Orchestrator.Dispatcher.RebaseRework
  alias Aiur.Ownership
  alias Aiur.Ownership.Fence
  alias Aiur.TicketLedger.Reasons
  alias Aiur.Tracker.{StateAdmission, StateTransitions}

  @doc "Checks the worker's durable claim before a daemon-side PR write on its behalf."
  @spec check_worker_ownership(String.t(), keyword()) :: :ok | {:error, Fence.verdict()}
  def check_worker_ownership(identifier, opts) do
    if Keyword.get_lazy(opts, :ownership_enabled, &Ownership.enabled?/0) do
      case Fence.check(identifier, Keyword.get(opts, :ownership_fence_opts, [])) do
        {:ok, _claim} -> :ok
        refusal -> {:error, refusal}
      end
    else
      :ok
    end
  end

  @doc false
  @spec record_worker_review(String.t(), term(), Path.t() | nil, String.t() | nil, keyword()) :: :ok | {:error, term()}
  defdelegate record_worker_review(identifier, pr, workspace, host, opts), to: WorkerHandoff, as: :record

  @doc false
  @spec schedule_agent_review_arm_retry(pos_integer(), String.t(), DateTime.t(), keyword()) :: :ok | {:error, term()}
  defdelegate schedule_agent_review_arm_retry(number, head, reset_at, opts), to: AgentReviewArmRetry, as: :schedule

  @doc "Apply requests in order, before the caller reads transition output."
  @spec apply_effects(State.t(), [Effect.t()]) :: State.t()
  def apply_effects(state, effects) do
    Enum.reduce(effects, state, fn effect, current ->
      case apply_effect(current, effect) do
        {_result, %State{} = next} -> next
        %State{} = next -> next
      end
    end)
  end

  @doc "Apply one effect, preserving resume/reactivate outcomes for dependent actions."
  @spec apply_effect(State.t(), Effect.t()) :: State.t() | {term(), State.t()}
  def apply_effect(state, {:terminate, id, cleanup?}), do: AgentTeardown.terminate_running_issue(state, id, cleanup?)
  def apply_effect(state, {:resume_paused, entry, operator?}), do: PauseResume.resume_paused_issue(state, entry, operator?)
  def apply_effect(state, {:reactivate, entry}), do: PauseResume.reactivate_issue(state, entry)
  def apply_effect(state, {:transition_control, entry, status, reason}), do: PauseResume.transition_control_status(state, entry, status, reason)
  def apply_effect(state, {:preserve_on_external_error, issue}), do: RetryEngine.preserve_running_issue_on_external_error(state, issue)
  def apply_effect(state, {:pause_for_ci_wait, issue}), do: CiLifecycle.pause_issue_for_ci_wait(state, issue)
  def apply_effect(state, {:maybe_deactivate_human_review, issue}), do: HumanReview.maybe_deactivate_human_review_issue(state, issue)

  @spec write_state(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def write_state(issue_id, to_state, opts) do
    writer = Keyword.fetch!(opts, :writer)
    true = is_atom(writer) and not is_nil(writer)

    result =
      with :ok <- check_handoff_input(issue_id, state_slug(to_state), writer, opts) do
        write_tracker_state(issue_id, to_state, writer, opts)
      end

    record(issue_id, :state, to_state, writer, opts, result)

    record_rework_kind(result, state_slug(to_state), issue_id, opts)

    if result == :ok and Keyword.has_key?(opts, :reason_modifiers) do
      case Reasons.replace_ci(opts[:identifier] || issue_id, opts[:reason_modifiers]) do
        :ok -> :ok
        {:error, reason} -> Logger.warning("ticket reason ledger update failed: issue_id=#{issue_id} reason=#{inspect(reason)}")
      end
    end

    result
  end

  # Every rework write states why: only a conflict rework keeps dispatch priority (#8801).
  defp record_rework_kind(:ok, "rework", issue_id, opts), do: RebaseRework.mark(opts[:identifier] || issue_id, opts[:rebase_only] == true)
  defp record_rework_kind(_result, _state, _issue_id, _opts), do: :ok

  defp write_tracker_state(issue_id, state, writer, opts) do
    tracker = Keyword.get(opts, :tracker, Tracker)
    adapter_opts = Keyword.drop(opts, [:writer, :identifier, :tracker, :reason_modifiers, :label_prefix, :current_labels, :handoff_server, :emit_state_label_alert_fun, :rebase_only])
    admit = fn from, to -> admit_state_write(from, to, writer, Keyword.put(opts, :issue_id, issue_id)) end
    update = fn -> tracker.update_issue_state(issue_id, state, adapter_opts) end

    StateAdmission.with_check(admit, fn -> with_writer(writer, update) end)
  end

  defp admit_state_write({:closed, from}, to, _writer, opts),
    do: admit_state_write(from, to, :closed_issue_repair, opts)

  defp admit_state_write(from, to, writer, opts) do
    from = state_slug(from)
    to = state_slug(to)
    transition = {from, to, writer}

    if StateTransitions.allowed?(from, to, writer) do
      :ok
    else
      emit_refusal(opts, "Refused lifecycle transition #{inspect(transition)}")
      refusal(transition)
    end
  end

  defp emit_refusal(opts, message) do
    issue = opts[:identifier] || opts[:issue_id]
    emit = Keyword.get(opts, :emit_state_label_alert_fun, &Signal.alert/2)

    emit.("ticket.#{issue}.state_transition_refused",
      message: "#{message} on ticket #{issue}.",
      reason: "Transition absent from the lifecycle table",
      needs_attention: true,
      severity: "warning"
    )
  end

  defp refusal({_from, "done", writer}) when writer in [:agent_tool, :turn_loop], do: {:error, :worker_cannot_mark_ticket_done}
  defp refusal(transition), do: {:error, {:illegal_ticket_transition, transition}}

  defp state_slug(from) when from in [nil, :none, "", "unlabelled"], do: :none

  defp state_slug(value) when is_binary(value) do
    case StatePolicy.normalize_state(value) do
      "canceled" -> "cancelled"
      state -> state
    end
  end

  defp state_slug(value), do: value

  defp check_handoff_input(issue_id, target, :agent_tool, opts) when target in ["human-review", "ci-wait"] do
    server = Keyword.get_lazy(opts, :handoff_server, &Orchestrator.server/0)
    issue = %Issue{id: issue_id, identifier: opts[:identifier] || issue_id}

    case GenServer.call(server, {:check_handoff_input, issue}) do
      [] ->
        :ok

      pending ->
        {:error,
         {:executor_message_pending,
          "Awaiting input delivery for #{Enum.join(pending, ", ")}. " <>
            "Read pull items with aiur_read_messages and act on them before handoff. Provider items arrive through the normal delivery path."}}
    end
  catch
    :exit, _reason -> {:error, {:handoff_fence_unavailable, "Aiur could not check for pending input. Retry the handoff."}}
  end

  defp check_handoff_input(_issue_id, _target, _writer, _opts), do: :ok

  @doc "Records a runtime reason change without changing tracker state."
  @spec write_reason_modifier(String.t(), :add | :remove, String.t(), keyword()) :: :ok | {:error, term()}
  def write_reason_modifier(identifier, action, suffix, _opts) when action in [:add, :remove] do
    if Labels.reason_modifier_suffix?(suffix) do
      case action do
        :add -> Reasons.update(identifier, [], [suffix])
        :remove -> Reasons.update(identifier, [suffix], [])
      end
    else
      {:error, {:invalid_reason_modifier, suffix}}
    end
  end

  @doc "Clears runtime waits owned by a worker while retaining CI and dependency evidence."
  @spec clear_transient_reason_modifiers(String.t(), keyword()) :: :ok | {:error, term()}
  def clear_transient_reason_modifiers(identifier, _opts) do
    Reasons.update(identifier, ~w(paused-usage-limit paused-decision paused-agent retrying handed-off), [])
  end

  @spec write_marker(String.t(), :add | :remove, String.t(), keyword()) :: :ok | {:error, term()}
  def write_marker(issue_id, action, label, opts) when action in [:add, :remove] do
    writer = Keyword.fetch!(opts, :writer)
    true = is_atom(writer) and not is_nil(writer)
    tracker = Keyword.get(opts, :tracker, Tracker)

    result =
      cond do
        action == :add and retired_reason_label?(label, opts) ->
          {:error, {:reason_owned_by_ticket_ledger, label}}

        lifecycle_label?(label, opts) ->
          emit_refusal(Keyword.put(opts, :issue_id, issue_id), "Refused direct lifecycle label #{action} for #{label}")
          {:error, {:state_label_requires_transition, label}}

        true ->
          with_writer(writer, fn -> write_tracker_marker(tracker, issue_id, action, label) end)
      end

    maybe_record_pause_writer(issue_id, action, label, writer, result, opts)
    record(issue_id, action, label, writer, opts, result)
    result
  end

  defp write_tracker_marker(tracker, issue_id, :add, label), do: tracker.add_label(issue_id, label)
  defp write_tracker_marker(tracker, issue_id, :remove, label), do: tracker.remove_label(issue_id, label)

  defp retired_reason_label?(label, opts) do
    with [prefix, suffix] <- String.split(String.downcase(label), ":", parts: 2),
         true <- suffix in Reasons.suffixes() do
      configured = Keyword.get_lazy(opts, :label_prefix, &Config.label_prefix/0)
      prefix in Config.lifecycle_label_prefixes(configured)
    else
      _ -> false
    end
  end

  defp lifecycle_label?(label, opts) do
    normalized = String.downcase(label)

    if String.ends_with?(normalized, Labels.state_labels("")) do
      prefix = Keyword.get_lazy(opts, :label_prefix, &Config.label_prefix/0)
      Enum.any?(Config.lifecycle_label_prefixes(prefix), &(normalized in Labels.state_labels(String.downcase(&1))))
    else
      false
    end
  end

  defp maybe_record_pause_writer(issue_id, action, label, :approval_pause, :ok, opts)
       when is_binary(issue_id) and is_binary(label) do
    if String.ends_with?(label, ":paused") do
      recorded_writer = if action == :add, do: :approval_pause, else: nil

      case Journal.record_pause_writer(issue_id, recorded_writer, Keyword.get(opts, :landing_watch_journal_opts, [])) do
        :ok -> :ok
        {:error, reason} -> Logger.warning("ticket pause provenance could not be recorded: issue_id=#{issue_id} reason=#{inspect(reason)}")
      end
    end
  end

  defp maybe_record_pause_writer(_issue_id, _action, _label, _writer, _result, _opts), do: :ok

  @spec write_comment(String.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def write_comment(issue_id, body, opts) do
    writer = Keyword.fetch!(opts, :writer)
    tracker = Keyword.get(opts, :tracker, Tracker)
    result = with_writer(writer, fn -> tracker.create_comment(issue_id, body) end)
    record(issue_id, :comment, body, writer, opts, result)
    result
  end

  @doc "Attributes a tracker operation to its owning writer, restoring the previous scope afterward."
  @spec with_writer(atom(), (-> result)) :: result when result: term()
  def with_writer(writer, fun) do
    previous = Process.get(:aiur_ticket_writer)
    Process.put(:aiur_ticket_writer, writer)

    try do
      fun.()
    after
      if previous == nil, do: Process.delete(:aiur_ticket_writer), else: Process.put(:aiur_ticket_writer, previous)
    end
  end

  defp record(issue_id, action, to, writer, opts, result) do
    meta = %{issue_id: issue_id, identifier: opts[:identifier], action: action, to: to, expected: opts[:expected_state], writer: writer, outcome: outcome(result)}
    # ponytail: daemon/CLI logs are durable evidence; IssueLog needs a ticket observation before subscribing.
    Logger.info("ticket_transition issue_id=#{issue_id} action=#{action} to=#{inspect(to)} expected=#{inspect(meta.expected)} writer=#{writer} outcome=#{inspect(meta.outcome)}")
    :telemetry.execute([:aiur, :ticket_transition], %{}, meta)
  end

  defp outcome(:ok), do: :ok
  defp outcome({:error, {:github, kind, _}}) when kind in [:timeout, :transport, :dns, :tls], do: :unknown
  defp outcome({:error, reason}) when reason in [:timeout, :deadline_exceeded], do: :unknown
  defp outcome(result), do: result
end
