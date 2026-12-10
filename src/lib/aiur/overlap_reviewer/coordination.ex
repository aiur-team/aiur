defmodule Aiur.OverlapReviewer.Coordination do
  @moduledoc false

  alias Aiur.AgentRunner.OverlapPrompt
  alias Aiur.{DecisionStore, Events}
  alias Aiur.Orchestrator.EventDelivery

  @spec deliver([map()], map(), MapSet.t(), MapSet.t(), keyword()) :: {MapSet.t(), MapSet.t()}
  def deliver(matches, running, prior_notices, prior_commands, opts \\ []) do
    for match <- matches, ticket <- match["self"]["tickets"], row = running[ticket], reduce: {MapSet.new(), MapSet.new()} do
      {notices, commands} ->
        notice = notice_key(ticket, row, match)
        notices = remember(notice, notices, prior_notices, fn -> notify(row.identifier, match, opts) end)

        commands = remember_command(command_pair(ticket, match), commands, prior_commands, row, opts)
        {notices, commands}
    end
  end

  defp remember_command(nil, current, _prior, _row, _opts), do: current
  defp remember_command(pair, current, prior, row, opts), do: remember(pair, current, prior, fn -> request(pair, row, opts) end)

  defp notice_key(ticket, row, %{"self" => self, "other" => other} = match) do
    {ticket, row.session_id, self["head"], other["repo"], other["pr"], other["branch"], other["tickets"], other["head"], match["paths"], match["components"]}
  end

  defp command_pair(ticket, %{"strong" => true, "self" => self, "other" => other}) do
    left = ticket_key(self["repo"], ticket)

    with [first | _] <- Enum.sort(self["running"]),
         ^ticket <- first,
         [peer | _] <- Enum.sort(other["running"]),
         right = ticket_key(other["repo"], peer),
         true <- left < right do
      {left, right}
    else
      _ -> nil
    end
  end

  defp command_pair(_ticket, _match), do: nil

  defp ticket_key(repo, ticket), do: "#{repo}##{ticket}"

  defp remember(key, current, prior, fun) do
    if MapSet.member?(prior, key) or MapSet.member?(current, key) or fun.() == :ok,
      do: MapSet.put(current, key),
      else: current
  end

  defp notify(identifier, match, opts) do
    send = Keyword.get(opts, :notify, &enqueue/2)
    send.(identifier, "Advisory overlap with another branch. Coordinate directly before duplicating work.\n" <> OverlapPrompt.evidence(match))
  end

  defp enqueue(identifier, message) do
    with {:ok, id} <- Events.reserve_durable_id() do
      EventDelivery.enqueue(identifier, %{id: id, topic: "ticket.#{identifier}.work_overlap", message: message, source: :system}, %{subscribed_to: []})
    end
  end

  defp request({left, right}, row, opts) do
    source_id = "overlap:" <> Base.url_encode64(:crypto.hash(:sha256, left <> ":" <> right), padding: false)

    payload = %{
      source_id: source_id,
      question: "Should #{left} and #{right} fold the overlapping work into one change or sequence their changes?",
      blocking: false,
      authority: :supervisor_allowed,
      reversibility: :reversible,
      context: %{short_summary: "Aiur observed similar planned work and a shared changed path."},
      options: [
        %{id: "sequence", label: "Sequence work", description: "Coordinate which change lands first and scope the second around it.", risk: "low"},
        %{id: "fold", label: "Fold work", description: "Coordinate one implementation and preserve any distinct work.", risk: "low"}
      ],
      recommendation: %{option_id: "sequence", reason: "Sequence preserves each ticket while the workers confirm which changes are shared."},
      consequence_of_delay: "Both workers can continue and coordinate directly."
    }

    ticket = Map.take(row, [:identifier, :title, :url, :tracker_identity])
    request = Keyword.get(opts, :request, &DecisionStore.request/2)

    case request.(payload, origin: :overlap_review, ticket: ticket, source: %{agent_id: "overlap-review", session_id: "live-overlap", event_id: source_id}) do
      {:ok, _result} -> :ok
      {:error, {:idempotency_conflict, _version}} -> :ok
      {:error, _reason} = error -> error
    end
  end
end
