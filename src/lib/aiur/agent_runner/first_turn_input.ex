defmodule Aiur.AgentRunner.FirstTurnInput do
  @moduledoc false

  alias Aiur.AgentRunner.{DeliveryCorrelation, Handoff, QueueDrain, TurnSupport}

  @spec attach(map(), String.t()) :: {String.t(), (map() -> term())}
  def attach(%{turn_number: 1, opts: opts, issue: issue, orchestrator: orchestrator}, prompt) do
    if opts[:reactivation] == true and not Handoff.active_resume?() do
      case QueueDrain.claim_next_operator_item(orchestrator, issue.identifier) do
        {:ok, item} -> attach_item(orchestrator, issue, item, prompt)
        :empty -> attach_without_input(prompt)
      end
    else
      attach_without_input(prompt)
    end
  end

  def attach(_context, prompt), do: attach_without_input(prompt)

  defp attach_item(orchestrator, issue, item, prompt) do
    case DeliveryCorrelation.prepare_operator_delivery(item, issue) do
      :ok ->
        acknowledge = fn metadata ->
          :ok = DeliveryCorrelation.record_provider_delivery(item, issue)
          DeliveryCorrelation.acknowledge_provider_delivery(orchestrator, item, metadata)
        end

        {prompt <> "\n\nExecutor message:\n" <> QueueDrain.queue_item_text(item), acknowledge}

      {:error, outcome} ->
        TurnSupport.best_effort_queue_bookkeeping(DeliveryCorrelation.settle_operator_delivery_failure(orchestrator, item, outcome), :settle, issue)
        attach_without_input(prompt)
    end
  end

  defp attach_without_input(prompt), do: {prompt, fn _metadata -> :ok end}
end
