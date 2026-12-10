defmodule Aiur.Commands.WorkflowGate do
  @moduledoc "The verdict contract for Command Requests that gate workflow attempts."

  alias Aiur.{Decision, DecisionAnswer}

  @spec validate_answer(Decision.t(), DecisionAnswer.t()) :: :ok | {:error, term()}
  def validate_answer(%Decision{kind: "workflow_gate"}, answer) do
    if outcome(answer), do: :ok, else: {:error, {:answer_invalid, {:option_id, :required}}}
  end

  def validate_answer(_decision, _answer), do: :ok

  @spec outcome(DecisionAnswer.t()) :: String.t() | nil
  def outcome(%DecisionAnswer{rejected: true}), do: "return"
  def outcome(%DecisionAnswer{selected_option_id: "approve"}), do: "approve"
  def outcome(%DecisionAnswer{selected_option_id: option}) when option in ["request_changes", "reject"], do: "return"
  def outcome(%DecisionAnswer{selected_option_id: "return:" <> stage}) when stage != "", do: "return"
  def outcome(_), do: nil

  @doc "The stage a send-back verdict names, or nil for the gate's default return stage."
  @spec return_to(DecisionAnswer.t()) :: String.t() | nil
  def return_to(%DecisionAnswer{rejected: true}), do: nil
  def return_to(%DecisionAnswer{selected_option_id: "return:" <> stage}) when stage != "", do: stage
  def return_to(_answer), do: nil
end
