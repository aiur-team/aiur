defmodule Aiur.Orchestrator.OperatorHolds do
  @moduledoc false

  alias Aiur.Instance.LeaderFence
  alias Aiur.{Issue, WorkflowEngine}
  alias Aiur.LandingWatch.Journal
  alias Aiur.Orchestrator.OperatorHolds.Notices
  alias Aiur.Orchestrator.TicketTransition

  @writer :operator_hold_expiry

  @spec labels([String.t()], String.t()) :: [String.t()]
  def labels(labels, prefix) do
    executor = "#{prefix}:executor:"
    Enum.filter(labels, &hold_label?(&1, prefix, executor))
  end

  defp hold_label?(label, prefix, executor) do
    label in ["#{prefix}:paused", "#{prefix}:conversation"] or
      (String.starts_with?(label, executor) and label != executor)
  end

  @spec reconcile(Issue.t(), String.t(), keyword()) :: :ok | {:error, term()}
  def reconcile(issue, prefix, opts) do
    markers = labels(issue.labels, prefix)

    with {:ok, decisions} <- evaluate(issue, markers, opts) do
      Enum.reduce_while(decisions, :ok, fn decision, :ok ->
        issue |> reconcile_hold(decision, prefix, opts) |> continue_reconcile()
      end)
    end
  end

  defp continue_reconcile(:ok), do: {:cont, :ok}
  defp continue_reconcile({:error, _reason} = error), do: {:halt, error}

  defp evaluate(_issue, [], _opts), do: {:ok, []}

  defp evaluate(issue, labels, opts) do
    timeline = Keyword.fetch!(opts, :timeline)
    policy = Keyword.get(opts, :policy, &WorkflowEngine.operator_holds/1)

    with {:ok, events} <- timeline.(issue) do
      now = Keyword.get_lazy(opts, :now, &DateTime.utc_now/0)
      policy.(%{now: DateTime.to_unix(now, :millisecond), labels: labels, events: Enum.map(events, &encode_event_id/1)})
    end
  end

  defp encode_event_id(%{"id" => id} = event) when is_integer(id), do: %{event | "id" => Integer.to_string(id)}
  defp encode_event_id(event), do: event

  defp reconcile_hold(_issue, %{"action" => "wait"}, _prefix, _opts), do: :ok

  defp reconcile_hold(issue, %{"label" => label, "action" => action} = hold, prefix, opts) when action in ["remind", "expire"] do
    with true <- operator_owned?(issue, hold, prefix, opts),
         {:ok, :release} <- Notices.reconcile(issue.id, hold, opts) do
      release(issue, label, hold, prefix, opts)
    else
      {:error, _reason} = error -> error
      _waiting -> :ok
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
        _unknown -> false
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
      remove = Keyword.get(opts, :remove, &TicketTransition.write_marker(&1, :remove, &2, writer: @writer))
      with_leader(opts, fn -> remove.(issue.id, label) end)
    else
      {:error, _reason} = error -> error
      _changed -> :ok
    end
  end

  defp with_leader(opts, write) do
    allowed = Keyword.get(opts, :leader, &LeaderFence.allowed?/0)
    if allowed.(), do: write.(), else: LeaderFence.error()
  end
end
