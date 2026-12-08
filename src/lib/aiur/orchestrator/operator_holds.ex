defmodule Aiur.Orchestrator.OperatorHolds do
  @moduledoc false

  alias Aiur.Instance.LeaderFence
  alias Aiur.{Issue, WorkflowEngine}
  alias Aiur.LandingWatch.Journal
  alias Aiur.Orchestrator.OperatorHolds.Notices
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.TicketLedger.HoldSchedule

  @writer :operator_hold_expiry
  @evidence_retry_ms :timer.hours(1)

  @spec labels([String.t()], String.t()) :: [String.t()]
  def labels(labels, prefix) do
    executor = "#{prefix}:executor:"
    labels |> Enum.filter(&hold_label?(&1, prefix, executor)) |> Enum.sort()
  end

  defp hold_label?(label, prefix, executor) do
    label in ["#{prefix}:paused", "#{prefix}:conversation"] or
      (String.starts_with?(label, executor) and label != executor)
  end

  @spec reconcile(Issue.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def reconcile(issue, prefix, opts) do
    markers = labels(issue.labels, prefix)
    opts = Keyword.put_new_lazy(opts, :now, &DateTime.utc_now/0)

    with [_ | _] <- markers,
         {:ok, decisions} <- evaluate(issue, markers, opts),
         {:ok, next_at} <- reconcile_decisions(issue, decisions, prefix, opts, evidence_retry(markers, decisions, opts)) do
      HoldSchedule.record(issue, markers, next_at, opts)
    else
      [] ->
        :ok

      {:error, reason} = error when reason == :timeline_page_limit_exceeded or elem(reason, 0) == :timeline_truncated ->
        with :ok <- HoldSchedule.record(issue, markers, retry_at(opts), opts), do: error

      {:error, _reason} = error ->
        error
    end
  end

  # An incomplete observation can become usable later, for example when the
  # tracker clock was ahead of ours. Space out reads while waiting for evidence.
  defp evidence_retry(markers, decisions, opts) do
    if length(decisions) < length(markers), do: retry_at(opts)
  end

  defp retry_at(opts), do: DateTime.to_unix(Keyword.fetch!(opts, :now), :millisecond) + @evidence_retry_ms

  defp reconcile_decisions(issue, decisions, prefix, opts, retry_at) do
    Enum.reduce_while(decisions, {:ok, retry_at}, fn decision, {:ok, next_at} ->
      case reconcile_hold(issue, decision, prefix, opts) do
        {:ok, nil} -> {:cont, {:ok, next_at}}
        {:ok, at} -> {:cont, {:ok, min(at, next_at || at)}}
        {:error, _reason} = error -> {:halt, error}
      end
    end)
  end

  defp evaluate(issue, labels, opts) do
    timeline = Keyword.fetch!(opts, :timeline)
    policy = Keyword.get(opts, :policy, &WorkflowEngine.operator_holds/1)

    with {:ok, events} <- timeline.(issue) do
      now = Keyword.fetch!(opts, :now)
      policy.(%{now: DateTime.to_unix(now, :millisecond), labels: labels, events: Enum.map(events, &encode_event_id/1)})
    end
  end

  defp encode_event_id(%{"id" => id} = event) when is_integer(id), do: %{event | "id" => Integer.to_string(id)}
  defp encode_event_id(event), do: event

  defp reconcile_hold(_issue, %{"action" => "wait", "expires_at" => expiry}, _prefix, _opts) do
    with {:ok, expires_at, _} <- DateTime.from_iso8601(expiry) do
      {:ok, expires_at |> DateTime.add(-1, :hour) |> DateTime.to_unix(:millisecond)}
    end
  end

  defp reconcile_hold(issue, %{"label" => label, "action" => action} = hold, prefix, opts) when action in ["remind", "expire"] do
    with true <- operator_owned?(issue, hold, prefix, opts),
         {:ok, :release} <- Notices.reconcile(issue.id, hold, opts) do
      release(issue, label, hold, prefix, opts)
    else
      {:ok, %DateTime{} = at} -> {:ok, DateTime.to_unix(at, :millisecond)}
      {:error, _reason} = error -> error
      false -> {:ok, nil}
    end
  end

  defp operator_owned?(issue, %{"label" => label, "actor" => actor}, prefix, opts) do
    if label == "#{prefix}:paused" do
      writer = Keyword.get(opts, :pause_writer, &Journal.pause_writer/1)
      bot = Keyword.get(opts, :bot_account)

      with {:ok, provenance} when provenance in [nil, "approval_pause"] <- writer.(issue.id),
           {:ok, daemon} <- Keyword.fetch!(opts, :author).() do
        human_labeler?(actor, daemon, bot)
      else
        {:error, _reason} = error -> error
        {:ok, _automation} -> false
      end
    else
      true
    end
  end

  # The approval journal is local and may miss the label write. GitHub's
  # label actor is required even when the journal has no pause record.
  defp human_labeler?(actor, daemon, bot) do
    login = String.downcase(actor)
    accounts = [String.downcase(daemon), if(is_binary(bot), do: String.downcase(bot))]
    login not in accounts and not String.ends_with?(login, "[bot]")
  end

  defp release(issue, label, hold, prefix, opts) do
    current_issue = Keyword.fetch!(opts, :current_issue)

    with {:ok, current} <- current_issue.(issue),
         true <- label in current.labels,
         {:ok, [^hold]} <- evaluate(current, [label], opts),
         true <- operator_owned?(current, hold, prefix, opts) do
      remove_hold(issue.id, label, opts)
    else
      {:error, _reason} = error -> error
      _changed -> {:ok, DateTime.to_unix(Keyword.fetch!(opts, :now), :millisecond)}
    end
  end

  defp remove_hold(id, label, opts) do
    remove = Keyword.get(opts, :remove, &TicketTransition.write_marker(&1, :remove, &2, writer: @writer))
    with :ok <- with_leader(opts, fn -> remove.(id, label) end), do: {:ok, nil}
  end

  defp with_leader(opts, write) do
    allowed = Keyword.get(opts, :leader, &LeaderFence.allowed?/0)
    if allowed.(), do: write.(), else: LeaderFence.error()
  end
end
