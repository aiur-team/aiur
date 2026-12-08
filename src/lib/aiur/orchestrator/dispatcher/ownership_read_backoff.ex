defmodule Aiur.Orchestrator.Dispatcher.OwnershipReadBackoff do
  @moduledoc """
  Counts consecutive polls where a ticket's owner could not be read through GraphQL or REST
  (#8822). At the limit it raises one attention and holds that ticket's reads for a backoff;
  later failures renew the backoff silently, and the next successful read resolves it.

  Pure over the per-ticket map the caller keeps, apart from the two alerts.
  """

  alias Aiur.{Issue, Signal}

  @limit 5
  @backoff_ms :timer.minutes(15)

  @type reads :: %{optional(String.t()) => %{failures: pos_integer(), until: integer() | nil}}

  @doc "The `{graphql, rest}` causes when `reason` says neither could read the ref, else nil."
  @spec double_failure(term()) :: {term(), term()} | nil
  def double_failure({:rest_fallback_failed, graphql, rest}), do: {graphql, rest}
  # A failed write whose confirming re-read failed both ways.
  def double_failure({:reread, reason}), do: double_failure(reason)
  def double_failure(_reason), do: nil

  @spec holding?(reads(), String.t(), integer()) :: boolean()
  def holding?(reads, id, now \\ System.monotonic_time(:millisecond)) do
    case reads do
      %{^id => %{until: until}} when is_integer(until) -> now < until
      _ -> false
    end
  end

  @doc "Records one admission result. Results that never read the ref leave the count unchanged."
  @spec observe(reads(), Issue.t(), term(), integer()) :: reads()
  def observe(reads, issue, result, now \\ System.monotonic_time(:millisecond))

  def observe(reads, issue, {:declined, :unknown, reason}, now) do
    case double_failure(reason) do
      {graphql, rest} -> failed(reads, issue, graphql, rest, now)
      nil -> end_streak(reads, issue.id)
    end
  end

  def observe(reads, issue, {:admitted, _, _, _}, _now), do: recovered(reads, issue)
  def observe(reads, issue, {:declined, kind, _}, _now) when kind in [:not_owner, :ambiguous, :placement], do: recovered(reads, issue)
  def observe(reads, _issue, _result, _now), do: reads

  # Another kind of failure breaks a streak still being counted; a raised attention stays open.
  defp end_streak(reads, id) do
    case reads do
      %{^id => %{failures: failures}} when failures < @limit -> Map.delete(reads, id)
      _ -> reads
    end
  end

  defp failed(reads, issue, graphql, rest, now) do
    failures = Map.get(reads, issue.id, %{failures: 0}).failures + 1

    if failures == @limit, do: raise_attention(issue, graphql, rest)

    until = if failures >= @limit, do: now + @backoff_ms
    Map.put(reads, issue.id, %{failures: failures, until: until})
  end

  defp recovered(reads, issue) do
    {entry, rest} = Map.pop(reads, issue.id)

    if entry && entry.failures >= @limit do
      alert(topic(issue) <> ".resolved", "Ticket #{issue.identifier}: the ownership record is readable again.", issue, false)
    end

    rest
  end

  defp raise_attention(issue, graphql, rest) do
    message =
      "Ticket #{issue.identifier} is held: its ownership record could not be read through GraphQL or REST " <>
        "on #{@limit} consecutive polls (GraphQL #{brief(graphql)}; REST #{brief(rest)}). " <>
        "Retrying every #{div(@backoff_ms, 60_000)} minutes."

    alert(topic(issue), message, issue, true)
  end

  defp alert(topic, message, issue, attention?) do
    Signal.agent_alert(topic, message,
      issue: issue.identifier,
      reason: message,
      needs_attention: attention?,
      severity: if(attention?, do: "warning", else: "info"),
      central: true,
      event_source: :system
    )
  end

  defp topic(issue), do: "ticket.#{issue.id}.agent.attention.ownership-unreadable"
  defp brief(reason), do: String.slice(inspect(reason), 0, 120)
end
