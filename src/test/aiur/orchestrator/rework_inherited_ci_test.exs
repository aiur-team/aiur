defmodule Aiur.Orchestrator.ReworkInheritedCITest do
  use ExUnit.Case, async: true

  alias Aiur.Orchestrator.ReworkGate

  @pr %{"head" => %{"sha" => "pr-head"}, "base" => %{"sha" => "pr-base"}}

  test "only human-review can attest exact-base red with matching required check sources" do
    opts = opts([check("Hex audit", 14)], [check("Hex audit", 14)])
    assert :inherited = ReworkGate.agent_handoff_blockers("42", "pr-head", opts)
    assert_received {:ci_status, "pr-base"}

    assert {:blocked, ["Hex audit"]} = ReworkGate.agent_handoff_blockers("42", "pr-head", Keyword.put(opts, :verify_inherited_failure, false))
    refute_received {:ci_status, "pr-base"}
  end

  test "a same-name failure from a different app does not attest a new red check" do
    opts = opts([check("Hex audit", 14), check("test", 14)], [check("Hex audit", 14), check("test", 22)])
    assert {:blocked, ["Hex audit", "test"]} = ReworkGate.agent_handoff_blockers("42", "pr-head", opts)
    assert_received {:ci_status, "pr-base"}
  end

  test "a different failure in the same check still needs rework" do
    base = put_in(check("test", 14), ["output", "summary"], "ExampleTest :: base failure")
    head = put_in(check("test", 14), ["output", "summary"], "ExampleTest :: added failure")
    assert {:blocked, ["test"]} = ReworkGate.agent_handoff_blockers("42", "pr-head", opts([head], [base]))
  end

  defp opts(head_runs, base_runs) do
    [
      verify_inherited_failure: true,
      open_pr_fetcher: fn "42" -> {:ok, @pr} end,
      required_checks_fetcher: fn _ -> {:ok, [%{name: "Hex audit", app_id: nil}, %{name: "test", app_id: nil}]} end,
      commit_ci_status_fetcher: fn sha ->
        send(self(), {:ci_status, sha})
        runs = if sha == "pr-head", do: head_runs, else: base_runs
        {:ok, %{check_runs: runs, commit_status: %{"statuses" => []}}}
      end
    ]
  end

  defp check(name, app), do: %{"name" => name, "status" => "completed", "conclusion" => "failure", "app" => %{"id" => app}, "output" => %{"summary" => "Vulnerability GHSA-1234 in locked dependency"}}
end
