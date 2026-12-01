defmodule Aiur.Retention.PolicyTest do
  use ExUnit.Case, async: true

  alias Aiur.Retention.Policy

  test "aggregates auxiliary data bytes by rule" do
    candidates = [
      %{path: "/logs/old", repository: nil, rule: :session_logs, bytes: 100},
      %{path: "/prewarm/latest", repository: "owner/repo", rule: :prewarm_base, bytes: 50}
    ]

    assert %{reclaimable_bytes: 150, rules: %{session_logs: 100, prewarm_base: 50}, candidates: ^candidates} = Policy.report(candidates)
  end
end
