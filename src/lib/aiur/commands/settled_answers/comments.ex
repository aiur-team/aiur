defmodule Aiur.Commands.SettledAnswers.Comments do
  @moduledoc """
  Follows the `## Answered decision` comments `Aiur.DecisionAnswerComment` writes back to the
  Command they mirror. Anyone sharing a login can type that format, so a comment only points:
  the answer and its conditions come from the Command store.
  """

  alias Aiur.Commands.SettledAnswers
  alias Aiur.{Decision, DecisionCommandType}
  alias Aiur.Protocol.MapAccess

  @marker ~r/<!-- aiur-decision-answer:([^\s>]+) -->/

  @spec find(map(), {:ok, [map()]} | {:error, term()}, (-> [Decision.t()])) :: SettledAnswers.answer() | nil
  def find(request, {:ok, comments}, decisions) do
    case Enum.flat_map(comments, &action_ids/1) do
      [] -> nil
      ids -> newest_match(request, MapSet.new(ids), decisions.())
    end
  end

  def find(_request, _error, _decisions), do: nil

  defp action_ids(comment) do
    case MapAccess.get(comment, :body) do
      body when is_binary(body) -> @marker |> Regex.scan(body, capture: :all_but_first) |> List.flatten()
      _ -> []
    end
  end

  defp newest_match(request, ids, decisions) do
    decisions
    |> Enum.filter(&same_ask?(&1, request))
    |> Enum.flat_map(fn decision ->
      answer = Decision.active_answer(decision)

      if answer && answer.action_id in ids && !answer.rejected && answer.decision_version == decision.version,
        do: [{decision, answer}],
        else: []
    end)
    |> Enum.max_by(fn {_decision, answer} -> answer.accepted_at end, DateTime, fn -> nil end)
    |> result()
  end

  defp same_ask?(decision, %{question: question, payload: payload}) do
    decision.decision_status in [:decided, :acknowledged, :resolved] and
      SettledAnswers.normalize(decision.question) == question and
      to_string(decision.authority) == to_string(MapAccess.get(payload, :authority) || default_authority(payload)) and
      labels(decision.options) == labels(MapAccess.get(payload, :options))
  end

  # The store derives an omitted authority from the request's kind.
  defp default_authority(payload) do
    case DecisionCommandType.for_kind(MapAccess.get(payload, :kind)) do
      %{authority: authority} -> authority
      _ -> :supervisor_allowed
    end
  end

  defp labels(options) when is_list(options),
    do: options |> Enum.map(&(is_map(&1) && String.downcase(to_string(MapAccess.get(&1, :label))))) |> Enum.sort()

  defp labels(_options), do: []

  defp result(nil), do: nil

  defp result({decision, answer}) do
    option = Enum.find(decision.options, &(&1.id == answer.selected_option_id))

    %{
      question: decision.question,
      answer: Enum.join(Enum.reject([option && option.label, answer.custom_response], &is_nil/1), ": "),
      source: "/commands/" <> URI.encode_www_form(decision.decision_id),
      answered_at: DateTime.to_iso8601(answer.accepted_at)
    }
  end
end
