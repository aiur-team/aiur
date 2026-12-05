defmodule Aiur.AgentRunner.HandoffCommandRetry do
  @moduledoc false

  @retry_seconds 30

  @doc "Allows one delayed retry of unreadable Command evidence per worker attempt."
  @spec run(term(), String.t(), (-> term()), (-> integer())) :: term()
  def run(retry, target, operation, clock) when target in ["ci-wait", "human-review"] do
    # The ticket's coordination task serializes access to these two cells.
    case :atomics.get(retry, 1) do
      0 ->
        attempt(retry, 0, operation, clock)

      1 ->
        remaining = :atomics.get(retry, 2) - clock.()
        if remaining > 0, do: {:error, {:handoff_commands_unavailable, remaining}}, else: attempt(retry, 1, operation, clock)

      2 ->
        {:error, :handoff_commands_retry_exhausted}
    end
  end

  def run(_retry, _target, operation, _clock), do: operation.()

  defp attempt(retry, attempts, operation, clock) do
    case operation.() do
      {:error, reason} = result ->
        if unavailable?(reason), do: delay_or_stop(retry, attempts, clock), else: reset(retry, result)

      result ->
        reset(retry, result)
    end
  end

  defp delay_or_stop(retry, 0, clock) do
    :atomics.put(retry, 2, clock.() + @retry_seconds)
    :atomics.put(retry, 1, 1)
    {:error, {:handoff_commands_unavailable, @retry_seconds}}
  end

  defp delay_or_stop(retry, 1, _clock) do
    :atomics.put(retry, 1, 2)
    {:error, :handoff_commands_retry_exhausted}
  end

  defp reset(retry, result) do
    :atomics.put(retry, 1, 0)
    result
  end

  defp unavailable?(:handoff_commands_unavailable), do: true
  defp unavailable?({:handoff_commands_unavailable, _message}), do: true
  defp unavailable?({:creator_review_gate, :outcome_evidence_unavailable}), do: true
  defp unavailable?(_reason), do: false
end
