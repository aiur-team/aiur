defmodule Aiur.Orchestrator.Dispatcher.RebaseRework do
  @moduledoc """
  Priority for reworks whose only job is to rebase onto a moved base (#8801).

  The conflict paths mark the ticket when they move it to rework with no open
  review findings. A marked ticket sorts ahead of other ready work, and one at a
  time may start past the CPU admission gate and the concurrency limit. Starting
  a worker, later review feedback, or a rework for any other reason clears the
  mark. The mark is kept in the ticket ledger so it survives a restart.
  """

  require Logger

  alias Aiur.Issue
  alias Aiur.Orchestrator.{CommentWake, DispatchPolicy, PauseGuard, Slots, State, TrackerTasks}
  alias Aiur.Orchestrator.Dispatcher.Selection
  alias Aiur.TicketLedger.Reasons

  @label "rebase-only rework"
  @cpu_signals [:cpu_pressure, :load, :run_queue]

  @spec mark(String.t(), boolean()) :: :ok
  def mark(identifier, rebase_only?) do
    case Reasons.record_rebase_only(identifier, rebase_only?) do
      :ok -> :ok
      {:error, reason} -> Logger.warning("rebase-only mark not recorded: issue=#{identifier} reason=#{inspect(reason)}")
    end
  end

  @doc "True for a ticket waiting in rework only to rebase."
  @spec waiting?(term()) :: boolean()
  def waiting?(%Issue{state: state, identifier: identifier}) when is_binary(state) and is_binary(identifier),
    do: DispatchPolicy.normalize_issue_state(state) == "rework" and Reasons.rebase_only?(identifier)

  def waiting?(_issue), do: false

  @spec rank(term()) :: 0 | 1
  def rank(issue), do: if(waiting?(issue), do: 0, else: 1)

  @doc "Drops the mark when PR review feedback arrives: the rework is no longer only a rebase."
  @spec review_feedback(State.t(), String.t() | integer(), map()) :: State.t()
  def review_feedback(state, identifier, event) do
    comment = Map.get(event, :comment) || Map.get(event, "comment") || %{}
    verdict = Map.get(comment, :state) || Map.get(comment, "state")

    unless verdict == "APPROVED" or CommentWake.benign_review_pass_comment?(event), do: mark(to_string(identifier), false)
    state
  end

  @doc """
  Starts one marked ticket when the CPU gate holds or no slot is free.

  Other admission holds (memory, disk, file descriptors, GitHub quota) still apply.
  """
  @spec dispatch(State.t(), [Issue.t()], :dispatch | {:hold, map()}, (State.t(), [Issue.t()] -> State.t())) :: State.t()
  def dispatch(%State{} = state, issues, gate, choose_fun) do
    state = prune(state)

    with true <- gated?(state, gate) and not PauseGuard.paused?(state) and slot_free?(state),
         {state, %Issue{} = issue} <- Selection.first_ready_candidate(state, Enum.filter(issues, &candidate?(&1, state))) do
      state |> reserve(issue.id) |> choose_fun.([issue]) |> settle(issue.id)
    else
      false -> state
      {state, nil} -> state
    end
  end

  @doc "True while no worker or pending start holds the reserved slot."
  @spec slot_free?(State.t()) :: boolean()
  def slot_free?(%State{} = state) do
    not Enum.any?(state.rebase_workers, fn {id, holds_slot?} -> holds_slot? and active_worker?(state, id) end) and
      not Enum.any?(state.priority_dispatch_reservations, fn {id, kind} ->
        kind == :rebase and TrackerTasks.issue_pending?(state, id)
      end)
  end

  @spec reserve(State.t(), String.t()) :: State.t()
  def reserve(%State{} = state, id), do: %{state | priority_dispatch_reservations: Map.put(state.priority_dispatch_reservations, id, :rebase)}

  @doc "Returns an unused reservation once no start is pending for the ticket."
  @spec settle(State.t(), String.t()) :: State.t()
  def settle(%State{} = state, id), do: if(TrackerTasks.issue_pending?(state, id), do: state, else: release(state, id))

  @spec reserved?(State.t(), [Issue.t()]) :: boolean()
  def reserved?(%State{} = state, issues), do: Enum.any?(issues, &(Map.get(state.priority_dispatch_reservations, &1.id) == :rebase))

  @doc "Uses up the mark when a worker starts, so the next dispatch has no priority."
  @spec started(State.t(), Issue.t()) :: State.t()
  def started(%State{} = state, %Issue{id: id, identifier: identifier}) when is_binary(identifier) do
    if Reasons.rebase_only?(identifier) do
      mark(identifier, false)
      workers = Map.put(state.rebase_workers, id, Map.get(state.priority_dispatch_reservations, id) == :rebase)
      release(%{state | rebase_workers: workers}, id)
    else
      %{state | rebase_workers: Map.delete(state.rebase_workers, id)}
    end
  end

  def started(state, _issue), do: state

  @doc "True when the running entry's worker was started as a rebase-only rework."
  @spec rebase_worker?(State.t() | nil, map()) :: boolean()
  def rebase_worker?(%State{rebase_workers: workers}, %{issue: %Issue{id: id}}), do: Map.has_key?(workers, id)
  def rebase_worker?(_state, _entry), do: false

  @doc "Prefixes the dispatch reason shown by `aiur status` and `aiur agents`."
  @spec reason_text(boolean(), String.t() | nil) :: String.t() | nil
  def reason_text(false, text), do: text
  def reason_text(true, nil), do: @label
  def reason_text(true, text), do: @label <> "; " <> text

  defp active_worker?(state, id) do
    case state.running do
      %{^id => entry} -> State.active_running_entry?(entry)
      _ -> false
    end
  end

  # A start that failed after its async claim leaves its reservation behind.
  defp prune(state) do
    reservations = Map.reject(state.priority_dispatch_reservations, fn {id, kind} -> kind == :rebase and not TrackerTasks.issue_pending?(state, id) end)
    %{state | priority_dispatch_reservations: reservations}
  end

  defp release(state, id), do: %{state | priority_dispatch_reservations: Map.delete(state.priority_dispatch_reservations, id)}

  defp gated?(_state, {:hold, %{signal: signal}}), do: signal in @cpu_signals
  defp gated?(state, :dispatch), do: Slots.available_slots(state) == 0

  defp candidate?(issue, state),
    do: waiting?(issue) and not TrackerTasks.issue_pending?(state, issue.id) and DispatchPolicy.dispatch_candidate?(issue, state)
end
