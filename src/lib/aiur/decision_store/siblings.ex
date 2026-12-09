defmodule Aiur.DecisionStore.Siblings do
  @moduledoc false
  # A rejected Command voids the other open questions in its `group:` on the
  # same ticket. Only `:open`/`:deferred` siblings are mooted, so a decided
  # (and possibly delivered) sibling keeps its answer.

  require Logger

  alias Aiur.Commands.Tags
  alias Aiur.Decision
  alias Aiur.DecisionAnswer
  alias Aiur.DecisionStore.Persistence
  alias Aiur.DecisionTicketKey

  @spec supersede_creator_commands(map(), Decision.t()) :: map()
  def supersede_creator_commands(state, replacement) do
    if creator_command?(replacement) do
      ticket = DecisionTicketKey.from_ticket(replacement.ticket)
      group = Tags.group(replacement.tags)

      data = %{
        reason_class: "superseded",
        detail: "Replaced by #{replacement.decision_id}.",
        actor: %{kind: :system, id: "superseded-by:#{replacement.decision_id}"}
      }

      state.current
      |> Map.values()
      |> Enum.filter(&superseded?(&1, replacement.decision_id, ticket, group))
      |> Enum.reduce(state, &moot(&2, &1, data))
    else
      state
    end
  end

  defp superseded?(candidate, replacement_id, ticket, group) do
    candidate.decision_id != replacement_id and
      candidate.decision_status == :open and is_nil(candidate.answer) and candidate.route_state != :with_executor and
      creator_command?(candidate) and DecisionTicketKey.from_ticket(candidate.ticket) == ticket and
      (is_nil(group) or Tags.group(candidate.tags) != group)
  end

  defp creator_command?(decision) do
    decision.ticket.identifier != "executor" and
      decision.kind not in ["legacy_attention", "native_question", "gateway_grant", "workflow_gate"] and
      is_nil(decision.legacy_attention) and decision.origin != :native_question and
      decision.audience != :executor and (decision.audience == :creator or decision.authority == :human_required)
  end

  # A host rejection is recorded as an answer flagged `rejected`.
  @spec moot_if_rejected(map(), Decision.t(), DecisionAnswer.t()) :: map()
  def moot_if_rejected(state, decision, %DecisionAnswer{rejected: true}), do: moot_after_rejection(state, decision)
  def moot_if_rejected(state, _decision, _answer), do: state

  @spec moot_after_rejection(map(), Decision.t()) :: map()
  def moot_after_rejection(state, %Decision{} = rejected) do
    case Tags.group(rejected.tags) do
      nil -> state
      group -> state.current |> Map.values() |> Enum.filter(&sibling?(&1, rejected, group)) |> Enum.reduce(state, &moot_rejected_sibling(&2, &1, rejected))
    end
  end

  defp sibling?(candidate, rejected, group) do
    candidate.decision_id != rejected.decision_id and candidate.decision_status in [:open, :deferred] and
      DecisionTicketKey.from_ticket(candidate.ticket) == DecisionTicketKey.from_ticket(rejected.ticket) and group in candidate.tags
  end

  defp moot_rejected_sibling(state, sibling, rejected) do
    data = %{
      reason_class: "sibling_rejected",
      detail: "Sibling Command #{rejected.decision_id} was rejected.",
      actor: %{kind: :system, id: "sibling-rejected:#{rejected.decision_id}"}
    }

    moot(state, sibling, data)
  end

  @doc false
  @spec moot(map(), Decision.t(), map()) :: map()
  def moot(state, sibling, data) do
    case Persistence.build_and_persist_event(:decision_mooted, sibling, data, DateTime.utc_now(), state) do
      {:ok, next_state, _updated} ->
        next_state

      {:error, reason} ->
        Logger.warning("aiur_decision_store phase=sibling_moot_failed decision_id=#{sibling.decision_id} reason=#{inspect(reason)}")
        Persistence.journal_failure_state(state, reason)
    end
  end
end
