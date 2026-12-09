defmodule Aiur.Orchestrator.Dispatcher.EmptyDispatch do
  @moduledoc """
  Holds a ticket that is dispatched again and again without progress (#8831).

  A dispatch is empty when neither a new commit nor a new Command appeared since the
  previous one. `@limit` empty dispatches inside `@window_ms` trip the breaker: the
  ticket gets one attention carrying the last handoff error, its tracker state becomes
  `blocked`, and dispatch skips it for one more window.
  """

  alias Aiur.AgentRunner.LastHandoffError
  alias Aiur.{Commands, Issue, Signal}
  alias Aiur.Orchestrator.Dispatcher.Budgets
  alias Aiur.Orchestrator.{State, TicketTransition, TrackerTasks}

  @limit 5
  @window_ms :timer.minutes(60)
  @read_timeout_ms 200

  @doc "Counts a dispatch. `{:trip, state}` means the ticket must not be dispatched."
  @spec record(State.t(), Issue.t(), integer(), keyword()) :: {:ok, State.t()} | {:trip, State.t(), pos_integer()}
  def record(%State{} = state, %Issue{id: id} = issue, now, opts \\ []) when is_binary(id) do
    evidence = Keyword.get_lazy(opts, :evidence, fn -> evidence(state, issue) end)
    entry = Map.get(history(state), id, %{evidence: nil, at: [], until: nil})

    entry =
      if entry.evidence == evidence,
        do: %{entry | at: [now | Enum.take_while(entry.at, &(now - &1 < @window_ms))]},
        else: %{entry | evidence: evidence, at: [now], until: nil}

    count = length(entry.at)

    if count >= @limit do
      {:trip, put(state, id, %{entry | at: [], until: now + @window_ms}), count}
    else
      {:ok, put(state, id, entry)}
    end
  end

  @doc "Holds a ticket locally for one window, e.g. when its GitHub state write cannot land."
  @spec hold(State.t(), String.t(), integer()) :: State.t()
  def hold(%State{} = state, id, now \\ System.monotonic_time(:millisecond)) do
    entry = Map.get(history(state), id, %{evidence: nil, at: [], until: nil})
    put(state, id, %{entry | at: [], until: now + @window_ms})
  end

  @spec holding?(State.t(), String.t(), integer()) :: boolean()
  def holding?(state, id, now \\ System.monotonic_time(:millisecond)) do
    case Map.get(history(state), id) do
      %{until: until} when is_integer(until) -> now < until
      _ -> false
    end
  end

  @doc "Raises the one attention and writes the `blocked` tracker state."
  @spec trip(State.t(), Issue.t(), pos_integer()) :: State.t()
  def trip(%State{} = state, %Issue{identifier: identifier} = issue, count) do
    reason = "Dispatched #{count} times in 60 minutes with no new commit and no new Command. Last handoff error: #{LastHandoffError.fetch(identifier)}"

    Signal.agent_alert("ticket.#{identifier}.agent.attention.empty_dispatch", "Ticket #{identifier} is held. #{reason}",
      issue: identifier,
      needs_attention: true,
      central: true
    )

    TrackerTasks.run(
      state,
      {:empty_dispatch_hold, issue.id},
      fn -> write_blocked(issue, reason) end,
      fn current, _result -> %{current | claimed: MapSet.delete(current.claimed, issue.id)} end
    )
  end

  defp write_blocked(%Issue{identifier: identifier, state: label}, reason) do
    with :ok <- TicketTransition.write_comment(identifier, "Blocked by the dispatch thrash breaker. " <> reason, writer: :dispatcher) do
      TicketTransition.write_state(identifier, "blocked", writer: :dispatcher, expected_state: label)
    end
  end

  defp evidence(state, %Issue{identifier: identifier} = issue) do
    {Budgets.observed_head_sha(state, issue.id), commands(identifier)}
  end

  # Bounded: a suspended DecisionStore must not stall dispatch.
  defp commands(identifier) do
    task = Task.async(fn -> read_commands(identifier) end)

    case Task.yield(task, @read_timeout_ms) || Task.shutdown(task, :brutal_kill) do
      {:ok, result} -> result
      _timeout_or_exit -> :unavailable
    end
  end

  defp read_commands(identifier) do
    case Commands.handoff_commands(%{identifier: identifier}, Commands.default_store()) do
      list when is_list(list) -> list |> Enum.map(&{&1.decision_id, &1.version}) |> Enum.sort()
      _unavailable -> :unavailable
    end
  catch
    _kind, _reason -> :unavailable
  end

  defp history(state), do: Map.get(state.dispatch_recovery, :empty_dispatch, %{})
  defp put(state, id, entry), do: put_in(state.dispatch_recovery[:empty_dispatch], Map.put(history(state), id, entry))
end
