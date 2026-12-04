defmodule Aiur.AgentRunner.DecisionStoreHandoffRetryTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentRunner.DecisionStoreHandoffRetry

  test "handoff retry delays grow exponentially and cap at one minute" do
    assert Enum.map(0..6, &DecisionStoreHandoffRetry.backoff_ms/1) == [1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000]
    assert DecisionStoreHandoffRetry.backoff_ms(20) == 60_000
  end

  test "only DecisionStore availability errors are retried" do
    refute DecisionStoreHandoffRetry.unavailable?(:stale_override_handoff)
    assert DecisionStoreHandoffRetry.unavailable?(:store_read_only)
    assert DecisionStoreHandoffRetry.unavailable?({:store_unavailable, :unavailable})
  end
end
