defmodule Aiur.LandingWatch.ApprovalGuard do
  @moduledoc """
  Runs `StaleApprovedHead.enforce/3` on each armed or queued PR before the landing
  watcher arms or enqueues anything, covering a missed synchronize webhook.

  A head confirmed current is journalled, so each head is read once.
  """

  alias Aiur.LandingWatch.{Classifier, Journal}
  alias Aiur.Orchestrator.StaleApprovedHead
  alias Aiur.{ReviewPolicy, TicketBranch}

  @marker "approval-current"

  @spec process(map(), keyword()) :: :continue | :ok | {:error, term()}
  def process(%{number: number, head: head} = observation, opts) do
    ticket = TicketBranch.ticket_id(get_in(Map.get(observation, :rest) || %{}, ["head", "ref"]))

    if is_binary(ticket) and landing?(observation) and may_be_stale?(observation) do
      check(ticket, number, head, opts)
    else
      :continue
    end
  end

  defp landing?(observation),
    do: is_map(Map.get(observation, :merge_queue_entry)) or is_map(Map.get(observation, :auto_merge_request))

  # Only a PR that was reviewed at some point has an approval to invalidate.
  defp may_be_stale?(observation) do
    raw = Map.get(observation, :raw) || %{}

    not Classifier.approved_at_head?(raw) and
      (match?([_ | _], get_in(raw, ["reviews", "nodes"])) or ReviewPolicy.reviewed_head(get_in(observation, [:rest, "body"])) != nil)
  end

  # The head is journalled only after the check passes, so an interrupted check runs again.
  defp check(ticket, number, head, opts) do
    with {:ok, state} <- Journal.state(opts) do
      if get_in(state, ["#{number}:#{head}", "alerts", @marker]),
        do: :continue,
        else: enforce(ticket, number, head, opts)
    end
  end

  defp enforce(ticket, number, head, opts) do
    enforce = Keyword.get(opts, :approval_enforce_fun, &StaleApprovedHead.enforce/3)

    case enforce.(ticket, number, Keyword.merge(opts, alert_read_failure?: false, push_event?: false)) do
      :current -> record(number, head, opts)
      # An unreadable approval blocks nothing: the PR is already armed. Retry next poll.
      :unverified -> :continue
      :withdrawn -> :ok
    end
  end

  defp record(number, head, opts) do
    with {:ok, _} <- Journal.claim_alert(number, head, @marker, opts), do: :continue
  end
end
