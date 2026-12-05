defmodule Aiur.Orchestrator.Dispatcher.ClaimChurn do
  @moduledoc false

  alias Aiur.{Issue, Signal}
  alias Aiur.Orchestrator.{DispatchPolicy, State}

  @claim_states ["todo", "in-progress"]
  @flip_limit 5
  @window_ms :timer.minutes(30)
  @history_limit 8

  @spec advance_clock(State.t(), integer()) :: State.t()
  def advance_clock(state, now) do
    history =
      history(state)
      |> Map.new(fn {id, entry} -> {id, expire(entry, now)} end)
      |> Map.filter(fn {_id, entry} -> now - entry.seen_at < 2 * @window_ms end)

    put_in(state.dispatch_recovery[:claim_churn], history)
  end

  @spec observe(State.t(), Issue.t(), integer()) :: State.t()
  def observe(state, %Issue{id: id, identifier: identifier, state: label}, now)
      when is_binary(id) and is_binary(identifier) do
    label = DispatchPolicy.state_slug(label)
    history = history(state)
    default = %{identifier: identifier, label: label, transitions: [], seen_at: now, turn_at: nil, until: nil}
    entry = history |> Map.get(id, default) |> record_transition(label, now)
    put_in(state.dispatch_recovery[:claim_churn], Map.put(history, id, entry))
  end

  def observe(state, _issue, _now), do: state

  @spec note_turn(State.t(), String.t()) :: State.t()
  def note_turn(state, id) do
    case Map.fetch(history(state), id) do
      {:ok, entry} -> put_in(state.dispatch_recovery[:claim_churn][id], %{entry | turn_at: System.monotonic_time(:millisecond)})
      :error -> state
    end
  end

  @spec holding?(State.t(), String.t(), integer()) :: boolean()
  def holding?(state, id, now \\ System.monotonic_time(:millisecond)) do
    case Map.get(history(state), id) do
      %{until: until} when is_integer(until) -> now < until
      _ -> false
    end
  end

  @spec describe_history(State.t(), String.t()) :: String.t()
  def describe_history(state, id) do
    case Map.get(history(state), id) do
      %{transitions: [_ | _] = transitions} ->
        transitions |> Enum.reverse() |> Enum.map_join(", ", fn {_at, from, to} -> "#{from} → #{to}" end)

      _ ->
        "none observed"
    end
  end

  defp record_transition(%{label: label} = entry, label, now), do: %{entry | seen_at: now}

  defp record_transition(entry, label, now) do
    transition = {now, entry.label || "unlabelled", label || "unlabelled"}
    entry = %{entry | label: label, seen_at: now, transitions: Enum.take([transition | entry.transitions], @history_limit)}
    maybe_back_off(entry, now)
  end

  defp maybe_back_off(%{until: until} = entry, _now) when is_integer(until), do: entry

  defp maybe_back_off(entry, now) do
    cutoff = max(now - @window_ms, entry.turn_at || now - @window_ms)

    flips =
      Enum.count(entry.transitions, fn {at, from, to} ->
        at > cutoff and from in @claim_states and to in @claim_states
      end)

    if flips > @flip_limit do
      message = "Ticket #{entry.identifier} flipped between todo and in-progress #{flips} times in 30 minutes without a worker turn. Retrying after a 30-minute backoff."
      Signal.agent_alert(topic(entry), message, issue: entry.identifier, needs_attention: true, central: true)
      %{entry | until: now + @window_ms}
    else
      entry
    end
  end

  defp expire(%{until: until} = entry, now) when is_integer(until) and now >= until do
    Signal.agent_alert(topic(entry) <> ".resolved", "The claim churn backoff expired.", issue: entry.identifier, central: true)
    %{entry | until: nil}
  end

  defp expire(entry, _now), do: entry

  defp history(state), do: Map.get(state.dispatch_recovery, :claim_churn, %{})

  defp topic(entry), do: "ticket.#{entry.identifier}.agent.attention.claim_churn"
end
