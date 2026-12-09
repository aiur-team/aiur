defmodule Aiur.DecisionDispatch do
  @moduledoc """
  Renders and sends one durable Decision answer through OperatorMessages.

  This module never persists state. `Aiur.DecisionStore` owns the outbox
  ordering and only calls `dispatch/2` after the answer event and current
  projection are durable.

  Delivery rule (#2711): an answer is addressed to the ticket
  (`decision.ticket.identifier`), not to the worker session that asked. The
  store dispatches only the newest answer of a `:decided` Command, and
  `OperatorMessages` queues it for whichever worker runs the ticket. So a later
  worker of the same ticket, for example after a requeue or a daemon restart,
  receives an answer that an earlier worker never saw. A `:moot` Command is
  never dispatched, and `DecisionStore.validate_delivery/2` refuses a queued
  copy of a mooted or replaced answer just before it reaches the agent.
  """

  alias Aiur.Commands.{DeliveryTarget, NativeAnswer}
  alias Aiur.{Decision, DecisionAnswer, DecisionRevisionDispatch}
  alias Aiur.DecisionAnswer.Feedback

  @max_message_chars 7_800

  @doc "Maximum rendered body accepted from this dispatcher."
  @spec max_message_chars() :: pos_integer()
  def max_message_chars, do: @max_message_chars

  @doc "Send an answered Decision through the correlated Executor-message path."
  @spec dispatch(Decision.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def dispatch(decision, opts \\ [])

  def dispatch(%Decision{revisions: [_revision | _]} = decision, opts) do
    DecisionRevisionDispatch.dispatch(decision, opts)
  end

  def dispatch(%Decision{answer: %DecisionAnswer{} = answer} = decision, opts) do
    attempt_id = Keyword.fetch!(opts, :attempt_id)
    retry_failed = Keyword.get(opts, :retry_failed, false)
    server = Keyword.get(opts, :operator_messages)
    send_fun = Keyword.get(opts, :send_fun, &send_through_target/3)

    correlation = %{
      decision_id: decision.decision_id,
      decision_version: answer.decision_version,
      action_id: answer.action_id,
      attempt_id: attempt_id,
      actor: answer.actor,
      answer_content_hash: answer.content_hash
    }

    payload = %{
      kind: :text,
      body: render(decision),
      # A creator answer is the input a live worker is waiting on, even when
      # its Command was non-blocking. Queue it urgently so the next safe tool
      # boundary injects it into the current turn.
      delivery_policy: :interrupt,
      fallback: :queue_next,
      action_id: answer.action_id,
      correlation: NativeAnswer.correlate(decision, answer, correlation),
      retry_failed: retry_failed,
      persist_across_restart?: true
    }

    send_fun.(server, decision.ticket.identifier, payload)
  end

  def dispatch(%Decision{}, _opts), do: {:error, :answer_missing}

  defp send_through_target(server, ticket_identifier, payload),
    do: DeliveryTarget.impl().send_correlated(server, ticket_identifier, payload)

  @doc "Render a concise, product-focused answer envelope for the agent."
  @spec render(Decision.t()) :: String.t()
  def render(%Decision{answer: %DecisionAnswer{} = answer} = decision) do
    response = NativeAnswer.render(decision, answer) || response_text(decision, answer)
    override = if overrides_default?(decision, answer), do: "This overrides the default you proceeded on; change course.", else: nil
    rationale = if answer.rationale, do: "Rationale: #{answer.rationale}", else: nil
    feedback = if answer.feedback != [], do: "Option feedback:\n" <> Feedback.render(answer.feedback), else: nil
    words = if is_binary(answer.operator_quote) and answer.operator_quote != "", do: "Operator's words (verbatim):\n#{answer.operator_quote}", else: nil

    lifecycle =
      Enum.join([lifecycle_correlation(decision, answer), lifecycle_instruction()], "\n\n")

    prefix =
      [override, response, words, rationale, feedback]
      |> Enum.reject(&is_nil/1)
      |> Enum.join("\n\n")

    bound(prefix, @max_message_chars - byte_size(lifecycle) - 2) <> "\n\n" <> lifecycle
  end

  defp overrides_default?(%Decision{blocking: false, recommendation: %{option_id: recommended}}, %DecisionAnswer{selected_option_id: selected})
       when is_binary(selected),
       do: selected != recommended

  defp overrides_default?(%Decision{blocking: false, recommendation: %{option_id: _recommended}}, %DecisionAnswer{selected_option_id: nil, custom_response: response})
       when is_binary(response) and response != "", do: true

  defp overrides_default?(_decision, _answer), do: false

  defp lifecycle_correlation(decision, answer) do
    "Decision lifecycle correlation: " <>
      Jason.encode!(%{
        decision_id: decision.decision_id,
        action_id: answer.action_id,
        expected_version: answer.decision_version
      })
  end

  defp lifecycle_instruction do
    "After applying this, emit `decision.acknowledged` and, when the work is done, `decision.resolved`, including the correlation fields above."
  end

  defp bound(body, limit) when byte_size(body) <= limit, do: body
  defp bound(body, limit), do: String.slice(body, 0, limit)

  defp response_text(_decision, %DecisionAnswer{rejected: true, custom_response: reason}) do
    "Command rejected by the operator. Reason: #{reason}"
  end

  defp response_text(decision, %DecisionAnswer{selected_option_id: option_id, custom_response: custom})
       when is_binary(option_id) do
    label =
      decision.options
      |> Enum.find(&(&1.id == option_id))
      |> case do
        nil -> "unknown option"
        option -> option.label
      end

    "Selected option `#{option_id}`: #{label}" <> if(custom, do: "\n\nCustom response: #{custom}", else: "")
  end

  defp response_text(_decision, %DecisionAnswer{custom_response: response}) do
    "Custom response: #{response}"
  end
end
