defmodule Aiur.DecisionStore.ReviewRounds do
  @moduledoc false
  # A Command tagged `review-round:<n>` is a ticket's review card for round n.
  # A ticket keeps one card per round: raising the round again updates that card,
  # and a higher round moots the earlier rounds' unanswered cards.

  alias Aiur.Commands.Tags
  alias Aiur.Decision
  alias Aiur.DecisionProjection
  alias Aiur.DecisionStore.Siblings
  alias Aiur.DecisionTicketKey
  alias Aiur.DecisionValidation

  @closed_without_answer [:moot, :dismissed, :expired]
  @replaceable [:open, :deferred, :expired]

  @type outcome :: :not_review | :new | {:duplicate, Decision.t()} | {:update, Decision.t(), keyword()} | {:reject, term()}

  @doc "How a freshly raised Command relates to the ticket's review cards."
  @spec evaluate(Decision.t(), keyword(), %{String.t() => Decision.t()}) :: outcome()
  def evaluate(decision, opts, current) do
    with round when is_integer(round) <- Tags.review_round(opts[:tags]),
         true <- eligible?(decision) do
      current |> cards(decision) |> evaluate_round(round, decision, opts)
    else
      _not_review -> :not_review
    end
  end

  defp evaluate_round(cards, round, decision, opts) do
    case Enum.find(cards, fn {card_round, card} -> card_round == round and live?(card) end) do
      {_round, card} -> raise_again(card, decision, opts)
      nil -> new_round(cards, round)
    end
  end

  @doc "Moots the unanswered cards that a newly created review card replaces."
  @spec supersede(map(), Decision.t()) :: map()
  def supersede(state, %Decision{} = replacement) do
    case Tags.review_round(replacement.tags) do
      nil ->
        state

      round ->
        data = %{
          reason_class: "superseded",
          detail: "Replaced by #{replacement.decision_id}.",
          actor: %{kind: :system, id: "superseded-by:#{replacement.decision_id}"}
        }

        state.current
        |> cards(replacement)
        |> Enum.filter(fn {card_round, card} ->
          card_round <= round and card.decision_id != replacement.decision_id and
            card.decision_status in @replaceable and is_nil(card.answer)
        end)
        |> Enum.reduce(state, fn {_round, card}, acc -> Siblings.moot(acc, card, data) end)
    end
  end

  defp cards(current, decision) do
    ticket = DecisionTicketKey.from_ticket(decision.ticket)

    for card <- Map.values(current),
        round = Tags.review_round(card.tags),
        eligible?(card) and DecisionTicketKey.from_ticket(card.ticket) == ticket,
        do: {round, card}
  end

  defp eligible?(decision) do
    decision.ticket.identifier != "executor" and is_nil(decision.legacy_attention) and
      decision.kind not in ["legacy_attention", "native_question", "gateway_grant", "workflow_gate"]
  end

  defp live?(card), do: not is_nil(card.answer) or card.decision_status not in @closed_without_answer

  defp new_round(cards, round) do
    latest = cards |> Enum.map(&elem(&1, 0)) |> Enum.max(fn -> round end)
    if latest > round, do: {:reject, {:stale_review_round, round, latest}}, else: :new
  end

  # An answered round is settled; the requester gets that answer back.
  defp raise_again(%{decision_status: status, answer: nil} = card, incoming, opts) when status in [:open, :deferred] do
    case merge(card, incoming, opts) do
      {:ok, %{content_hash: hash}} when hash == card.content_hash -> {:duplicate, card}
      # A new request version starts unattributed, so carry the card's attributes forward.
      {:ok, merged} -> {:update, merged, card |> Map.take([:requester, :origin, :native, :questions, :tags]) |> Map.to_list()}
      {:error, reason} -> {:reject, reason}
    end
  end

  defp raise_again(card, _incoming, _opts), do: {:duplicate, card}

  defp merge(card, incoming, opts) do
    old = DecisionProjection.to_request_payload(card)
    new = DecisionProjection.to_request_payload(incoming)

    payload =
      Map.merge(old, %{
        "context" => merge_context(old["context"], new["context"], card.question, incoming.question),
        "options" => merge_options(old["options"], new["options"]),
        "artifacts" => Enum.uniq(List.wrap(old["artifacts"]) ++ List.wrap(new["artifacts"])),
        "media" => Enum.uniq(List.wrap(old["media"]) ++ List.wrap(new["media"])),
        "recommendation" => new["recommendation"] || old["recommendation"],
        "consequence_of_delay" => new["consequence_of_delay"] || old["consequence_of_delay"]
      })
      |> Map.merge(stricter(card, incoming))

    normalize_opts =
      [ticket: card.ticket, requester: card.requester, source: incoming.source, provenance: card.provenance, now: incoming.created_at]
      |> Keyword.merge(Keyword.take(opts, [:safe_roots]))

    with {:ok, merged} <- DecisionValidation.normalize(payload, normalize_opts) do
      {:ok, %{merged | decision_id: card.decision_id, version: card.version + 1}}
    end
  end

  # A merge never drops a dispatch gate or a human-only boundary.
  defp stricter(card, incoming) do
    authority = if incoming.authority == :human_required, do: :human_required, else: card.authority
    audience = if incoming.audience == :creator, do: :creator, else: card.audience
    audience = if authority == :human_required and audience == :executor, do: nil, else: audience
    reversibility = if card.reversibility == :reversible, do: incoming.reversibility, else: card.reversibility
    urgency = Enum.max_by([card.urgency, incoming.urgency], fn level -> Enum.find_index(Decision.urgencies(), &(&1 == level)) end)

    %{
      "blocking" => card.blocking or incoming.blocking,
      "authority" => Atom.to_string(authority),
      "audience" => audience && Atom.to_string(audience),
      "reversibility" => Atom.to_string(reversibility),
      "urgency" => Atom.to_string(urgency)
    }
  end

  defp merge_context(old, new, old_question, new_question) do
    old = old || %{}
    new = new || %{}
    asked = if new_question != old_question, do: new_question

    long =
      Enum.reduce([asked, new["long_context_markdown"]], old["long_context_markdown"], &append_text/2)

    new
    |> Map.merge(old, fn _key, newer, older -> older || newer end)
    |> Map.put("long_context_markdown", long)
  end

  defp append_text(nil, text), do: text
  defp append_text(addition, nil), do: addition
  defp append_text(addition, text), do: if(String.contains?(text, addition), do: text, else: text <> "\n\n" <> addition)

  # Same option id: the newer evidence wins field by field. New ids are appended.
  defp merge_options(old, new) do
    old = List.wrap(old)
    new = List.wrap(new)
    updates = Map.new(new, &{&1["id"], &1})
    known = MapSet.new(old, & &1["id"])

    Enum.map(old, &update_option(&1, Map.get(updates, &1["id"], %{}))) ++ Enum.reject(new, &MapSet.member?(known, &1["id"]))
  end

  defp update_option(option, update), do: Map.merge(option, update, &newer_value/3)

  defp newer_value(_key, older, newer), do: if(newer in [nil, []], do: older, else: newer)
end
