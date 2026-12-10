defmodule Aiur.WorkflowEngine.Commands do
  @moduledoc false

  alias Aiur.Commands.WorkflowGate
  alias Aiur.{Decision, DecisionAnswer, DecisionStore}

  # Stays under the Command's 20,000-character long-context limit.
  @evidence_limit 19_000

  @spec request(map(), map(), map(), [String.t()] | nil, map() | nil, GenServer.server()) :: {:ok, String.t()} | {:error, term()}
  def request(ticket, attempt, gate, targets, evidence, store) do
    source_id = "workflow-gate:" <> attempt["id"]
    context = gate |> Map.take(["authority_basis"]) |> put_evidence(evidence)

    payload = %{
      source_id: source_id,
      kind: "workflow_gate",
      question: "#{gate["question"]} (#{attempt["stage"]}, round #{attempt["round"]})",
      context: context,
      authority: gate["authority"],
      blocking: false,
      options: [%{id: "approve", label: "Approve"} | return_options(targets)]
    }

    # A delegated gate waits for the Executor; without the audience, routing hands it to the requester.
    payload = if gate["authority"] == "supervisor_allowed", do: Map.put(payload, :audience, "executor"), else: payload

    case DecisionStore.request(payload, [ticket: ticket_context(ticket), workflow_gate?: true], store) do
      {:ok, %{decision: %Decision{decision_id: id, source_id: ^source_id, kind: "workflow_gate"}}} -> {:ok, id}
      {:error, _} = error -> error
      _ -> {:error, :workflow_gate_command_mismatch}
    end
  end

  @spec outcome(String.t(), GenServer.server()) :: {:ok, map()} | :pending
  def outcome(id, store) do
    with {:ok, %{decision: %Decision{decision_status: :decided, kind: "workflow_gate"} = decision, health: :writable}} <- DecisionStore.retained_lookup(id, store),
         %DecisionAnswer{} = answer <- Decision.active_answer(decision),
         outcome when is_binary(outcome) <- WorkflowGate.outcome(answer) do
      {:ok,
       %{
         command_id: id,
         action_id: answer.action_id,
         accepted_at: answer.accepted_at,
         outcome: outcome,
         return_to: WorkflowGate.return_to(answer),
         feedback: %{rationale: answer.rationale || answer.custom_response, entries: answer.feedback}
       }}
    else
      _ -> :pending
    end
  end

  @spec retire(String.t(), GenServer.server()) :: :ok | {:error, term()}
  def retire(id, store) do
    case DecisionStore.get(id, store) do
      {:ok, %Decision{version: version, decision_status: status}} when status in [:open, :deferred] ->
        payload = %{expected_version: version, reason_class: "workflow_attempt_superseded"}

        case DecisionStore.moot(id, payload, [actor: %{kind: :system, id: "workflow-engine"}], store) do
          {:ok, _} -> :ok
          {:error, _} = error -> error
        end

      _ ->
        :ok
    end
  end

  # A gate with several return stages lets the reviewer choose where the work goes back to.
  defp return_options([_, _ | _] = targets), do: Enum.map(targets, &%{id: "return:" <> &1, label: "Send back to #{&1}"})

  defp return_options(_targets) do
    [%{id: "request_changes", label: "Request changes"}, %{id: "reject", label: "Reject"}]
  end

  # Verdicts come first so truncation cuts stage output, not the review history.
  defp put_evidence(context, %{"stages" => stages, "verdicts" => verdicts}) when stages != [] or verdicts != [] do
    markdown = Enum.join(["## Earlier verdicts" | verdict_lines(verdicts)] ++ ["## Stage output" | Enum.map(stages, &stage_section/1)], "\n\n")
    Map.put(context, "long_context_markdown", truncate(markdown))
  end

  defp put_evidence(context, _evidence), do: context

  defp truncate(text) do
    marker = "\n\n(truncated)"
    if String.length(text) > @evidence_limit, do: String.slice(text, 0, @evidence_limit - String.length(marker)) <> marker, else: text
  end

  # Stage output, artifact refs and rationales are untrusted, so each renders on one line and cannot forge a verdict line.
  # Jason escapes control characters, so the output stays on one line inside an indented code block.
  defp stage_section(stage) do
    artifacts = Enum.map(stage["artifacts"], &"- artifact `#{code(&1["ref"])}` captured #{code(&1["captured_at"])}")
    Enum.join(["### #{code(stage["stage"])}, round #{stage["round"]}", "    " <> Jason.encode!(stage["output"]) | artifacts], "\n")
  end

  defp verdict_lines([]), do: ["None yet."]

  defp verdict_lines(verdicts) do
    Enum.map(verdicts, fn verdict ->
      action = if verdict["outcome"] == "approve", do: "approved", else: "sent back to #{code(verdict["return_to"])}"
      rationale = if verdict["rationale"], do: ": " <> one_line(verdict["rationale"]), else: ""
      "- #{code(verdict["stage"])}, round #{verdict["round"]}: #{action}#{rationale}"
    end)
  end

  defp one_line(value), do: String.replace(to_string(value), ~r/[\x00-\x1F\x7F\x{2028}\x{2029}]/u, " ")
  defp code(value), do: value |> one_line() |> String.replace("`", "'")

  defp ticket_context(ticket) do
    %{id: ticket["id"], identifier: ticket["identifier"], title: ticket["title"], url: ticket["url"]}
  end
end
