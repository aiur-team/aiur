defmodule Aiur.AgentTools.DecisionRejectionHintTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentTools.{DecisionRejectionHint, Errors}

  test "session provenance errors identify the runtime field and source" do
    error = %{"message" => "Decision request was rejected by the durable DecisionStore."}

    assert %{"message" => message} =
             DecisionRejectionHint.apply(
               error,
               {:decision_invalid, {:provenance, {:requested_model, :invalid_format}}}
             )

    assert message =~ "session runtime provenance field `requested_model`"
    assert message =~ "not the decision payload"

    assert %{"error" => %{"message" => formatted}} =
             Errors.payload({
               :decision_rejected,
               {:decision_invalid, {:provenance, {:requested_model, :invalid_format}}}
             })

    assert formatted == message
  end

  test "unrelated decision validation failures retain their original message" do
    error = %{"message" => "Decision request was rejected by the durable DecisionStore."}

    assert DecisionRejectionHint.apply(error, {:decision_invalid, {:blocking, :required}}) == error
  end
end
