defmodule Aiur.WorkflowEngine.Commands do
  @moduledoc false

  alias Aiur.Commands.WorkflowGate
  alias Aiur.{Decision, DecisionAnswer, DecisionStore}

  @spec request(map(), map(), map(), [String.t()] | nil, GenServer.server()) :: {:ok, String.t()} | {:error, term()}
  def request(ticket, attempt, gate, targets, store) do
    source_id = "workflow-gate:" <> attempt["id"]
    context = Map.take(gate, ["authority_basis"])

    payload = %{
      source_id: source_id,
      kind: "workflow_gate",
      question: "#{gate["question"]} (#{attempt["stage"]}, round #{attempt["round"]})",
      context: context,
      authority: gate["authority"],
      blocking: false,
      options: [%{id: "approve", label: "Approve"} | return_options(targets)]
    }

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

  defp ticket_context(ticket) do
    %{id: ticket["id"], identifier: ticket["identifier"], title: ticket["title"], url: ticket["url"]}
  end
end
