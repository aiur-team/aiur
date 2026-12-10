defmodule Aiur.Optimizer.Approvals do
  @moduledoc false

  alias Aiur.{Commands, Decision, DecisionStore}

  @kind "optimizer_recommendation"

  @spec submit(map(), keyword()) :: {:ok, [map()]} | {:error, term()}
  def submit(%{"id" => id, "project" => project, "recommendations" => recommendations}, opts) do
    Enum.reduce_while(recommendations, {:ok, []}, fn recommendation, {:ok, saved} ->
      case request(project, id, recommendation, opts) do
        {:ok, %{decision: decision}} -> {:cont, {:ok, [Map.put(recommendation, "command_id", decision.decision_id) | saved]}}
        {:error, _reason} = error -> {:halt, error}
      end
    end)
    |> case do
      {:ok, reversed} -> {:ok, Enum.reverse(reversed)}
      error -> error
    end
  end

  @spec approval_time(String.t(), keyword()) :: String.t() | nil
  def approval_time(id, opts) do
    with {:ok, %{kind: @kind} = decision} <- DecisionStore.get(id, Keyword.get(opts, :store, DecisionStore)),
         %{actor: %{kind: :operator}, selected_option_id: "approve", rejected: false, accepted_at: time} <- Decision.active_answer(decision) do
      DateTime.to_iso8601(time)
    else
      _unapproved -> nil
    end
  end

  defp request(project, id, recommendation, opts) do
    source_id = "optimizer:" <> Base.url_encode64(:crypto.hash(:sha256, Jason.encode!([project, id, recommendation["key"]])), padding: false)
    request_opts = [ticket: %{identifier: "executor"}, requester: %{kind: :executor, executor_id: "optimizer"}, origin: :executor_cli]
    Commands.request(payload(project, source_id, recommendation), request_opts, Keyword.get(opts, :store, DecisionStore))
  end

  defp payload(project, source_id, recommendation) do
    %{
      kind: @kind,
      source_id: source_id,
      question: "Approve this workflow change for #{project}? #{recommendation["title"]}",
      authority: :human_required,
      reversibility: :reversible,
      blocking: false,
      options: [
        %{id: "decline", label: "Leave the workflow as is"},
        %{id: "approve", label: "Authorize the named owner to implement the change"}
      ],
      recommendation: %{option_id: "decline", reason: "Keep the current workflow until you have reviewed the evidence."},
      consequence_of_delay: "The workflow continues as configured. Approval does not apply the change.",
      context: %{
        short_summary: recommendation["evidence"],
        long_context_markdown:
          Enum.join(
            [
              recommendation["change"],
              "**Evidence**\n" <> recommendation["evidence"],
              "**Estimated benefit**\n" <> recommendation["benefit"],
              "**Effort**\n" <> recommendation["effort"],
              "**Risk**\n" <> recommendation["risk"],
              "**Owner**\n" <> recommendation["owner"]
            ],
            "\n\n"
          )
      }
    }
  end
end
