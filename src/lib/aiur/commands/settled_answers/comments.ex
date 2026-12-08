defmodule Aiur.Commands.SettledAnswers.Comments do
  @moduledoc "Reads the `## Answered decision` comments `Aiur.DecisionAnswerComment` writes, from trusted authors only."

  alias Aiur.Commands.SettledAnswers
  alias Aiur.Protocol.MapAccess

  @answer ~r/<!-- aiur-decision-answer:[^>]+-->\s*\*\*Question:\*\*\s*(?<question>.*?)\n\s*\*\*Answer:\*\*\s*(?<answer>.*?)\n\s*\*\*Answered by:\*\*.*?\*\*Answered at:\*\*\s*(?<at>\S+)/su

  @spec find(String.t(), {:ok, [map()]} | {:error, term()}) :: SettledAnswers.answer() | nil
  def find(question, {:ok, comments}) do
    # Comments arrive oldest first; the newest answer wins.
    comments
    |> Enum.reverse()
    |> Enum.find_value(&match(&1, question))
  end

  def find(_question, _error), do: nil

  defp match(comment, wanted) do
    with true <- MapAccess.get(comment, :authoritative) == true,
         body when is_binary(body) <- MapAccess.get(comment, :body),
         %{"question" => question, "answer" => answer, "at" => at} <- Regex.named_captures(@answer, String.replace(body, "\r\n", "\n")),
         true <- SettledAnswers.normalize(question) == wanted do
      %{question: question, answer: answer, source: MapAccess.get(comment, :html_url) || "ticket comment", answered_at: at}
    else
      _ -> nil
    end
  end
end
