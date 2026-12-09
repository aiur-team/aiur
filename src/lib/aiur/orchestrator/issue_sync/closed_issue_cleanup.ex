defmodule Aiur.Orchestrator.IssueSync.ClosedIssueCleanup do
  @moduledoc false

  alias Aiur.GitHub.{Config, Labels, StatePolicy}
  alias Aiur.Issue
  alias Aiur.Orchestrator.{DispatchPolicy, MergeStateWriter, MergeTransition, TicketTransition, TrackerTasks}
  alias Aiur.{Signal, Tracker}

  @terminal_states ~w(done cancelled)

  @doc false
  @spec cleanup(Issue.t(), keyword()) :: :ok | :skipped | {:error, term()}
  def cleanup(%Issue{} = issue, opts \\ []) do
    prefix = Keyword.get_lazy(opts, :label_prefix, &Config.label_prefix/0)

    if stale_lifecycle_labels?(issue, prefix) do
      identifier = issue.identifier || issue.id
      closure = Keyword.get(opts, :issue_closure_fun, fn id -> Tracker.issue_closure(id, 1) end)
      update = Keyword.get(opts, :update_state_fun, &write_terminal_state/3)

      with {:ok, %{open?: false, state_reason: reason}} <- closure.(identifier),
           target <- terminal_target(issue.state_labels || [], reason) do
        alert = Keyword.get(opts, :alert_fun, &Signal.alert/2)

        alert.("ticket.#{identifier}.closed_lifecycle_labels",
          issue: identifier,
          message: "Closed issue #{identifier} has stale or conflicting lifecycle labels.",
          reason: "Issue sync is restoring its terminal lifecycle label.",
          severity: "warning",
          needs_attention: false,
          central: true
        )

        update.(identifier, target,
          expected_state: "Closed",
          clear_terminal_state_labels: lifecycle_labels(prefix) -- [StatePolicy.state_label(prefix, target)],
          closed_lifecycle_only: true
        )
      else
        {:ok, %{open?: true}} -> :skipped
        {:error, :unsupported} -> :skipped
        {:error, reason} -> {:error, reason}
        other -> {:error, {:invalid_issue_closure, other}}
      end
    else
      :skipped
    end
  end

  defp write_terminal_state(identifier, target, opts) do
    TicketTransition.write_state(identifier, target, Keyword.merge([writer: :issue_sync], opts))
  end

  @doc false
  @spec stale_lifecycle_labels?(Issue.t(), String.t()) :: boolean()
  def stale_lifecycle_labels?(%Issue{} = issue, prefix) do
    prefix = String.downcase(prefix)
    closed? = DispatchPolicy.normalize_issue_state(issue.state) == "closed" or match?(%DateTime{}, issue.closed_at)
    states = Enum.map(issue.state_labels || [], &DispatchPolicy.normalize_issue_state/1)
    residue_labels = lifecycle_labels(prefix) -- Enum.map(@terminal_states, &StatePolicy.state_label(prefix, &1))

    observed = Issue.label_names(issue) ++ Enum.map(states, &StatePolicy.state_label(prefix, &1))

    closed? and
      (Enum.any?(observed, &(&1 in residue_labels)) or Enum.count(@terminal_states, &(StatePolicy.state_label(prefix, &1) in observed)) > 1)
  end

  @doc false
  @spec webhook(map(), map(), GenServer.server() | nil) :: :ok
  def webhook(%{kind: :issue_state, ticket: identifier, action: action}, %{"issue" => %{"state" => "closed"} = body}, orchestrator)
      when action in ["labeled", "closed"] do
    prefix = Config.label_prefix()
    labels = Enum.map(body["labels"] || [], &String.downcase(&1["name"] || ""))

    with true <- stale_lifecycle_labels?(%Issue{state: "Closed", labels: labels}, prefix),
         pid when is_pid(pid) <- orchestrator && GenServer.whereis(orchestrator) do
      send(pid, {:reconcile_closed_issue, identifier, 0})
    end

    :ok
  end

  def webhook(_hint, _payload, _orchestrator), do: :ok

  @doc false
  @spec reconcile(Aiur.Orchestrator.State.t(), String.t(), non_neg_integer()) :: Aiur.Orchestrator.State.t()
  def reconcile(state, identifier, attempt) do
    TrackerTasks.chain(
      state,
      {:closed_issue_cleanup, identifier},
      fn ->
        with {:ok, [issue]} <- Tracker.fetch_issue_states_by_ids([identifier]),
             false <- MergeStateWriter.foreign_issue?(issue) do
          cleanup(issue)
        end
      end,
      fn current, result ->
        retry_failed_delivery(identifier, attempt, result)
        current
      end
    )
  end

  defp retry_failed_delivery(identifier, attempt, {:error, reason}) do
    if attempt < 3 and retryable?(reason) do
      Process.send_after(self(), {:reconcile_closed_issue, identifier, attempt + 1}, retry_delay(reason, attempt))
    else
      Signal.alert("ticket.#{identifier}.closed_lifecycle_cleanup_failed",
        issue: identifier,
        message: "Closed issue #{identifier} could not be checked or repaired.",
        reason: Signal.reason_class(reason),
        severity: "warning",
        needs_attention: false,
        central: true
      )
    end
  end

  defp retry_failed_delivery(_identifier, _attempt, _result), do: :ok

  defp retryable?(:tracker_task_timeout), do: true
  defp retryable?(reason), do: MergeTransition.retryable_terminal_write_error?(reason, true)

  defp retry_delay({:aiur, :locally_held, hold}, attempt), do: retry_delay({:github, :local_hold, %{hold: hold}}, attempt)

  defp retry_delay({:github, :local_hold, %{hold: %{reset_at: %DateTime{} = reset_at}}}, attempt) do
    max(DateTime.diff(reset_at, DateTime.utc_now(), :millisecond), retry_delay(nil, attempt))
  end

  defp retry_delay(_reason, attempt), do: 60_000 * (attempt + 1)

  defp lifecycle_labels(prefix) do
    Labels.state_labels(prefix) ++
      Labels.reason_modifier_labels(prefix) ++
      Enum.map(~w(paused parked queued rate-limit-fallback body-fix canceled), &StatePolicy.state_label(prefix, &1))
  end

  defp terminal_target(states, reason) do
    case Enum.filter(states, &(&1 in @terminal_states)) do
      [terminal] -> terminal
      _missing_or_conflicting when reason in ["not_planned", "duplicate"] -> "cancelled"
      _missing_or_conflicting -> "done"
    end
  end
end
