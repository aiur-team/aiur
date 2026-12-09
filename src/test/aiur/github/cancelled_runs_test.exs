defmodule Aiur.GitHub.CancelledRunsTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.CancelledRuns

  defp run(at, login), do: %{"created_at" => at, "triggering_actor" => %{"login" => login}}

  test "counts only runs since the PR started and triggered by the worker" do
    runs = [
      run("2025-12-01T00:00:00Z", "worker"),
      run("2026-01-02T00:00:00Z", "worker"),
      run("2026-01-02T01:00:00Z", "executor"),
      run("2026-01-02T02:00:00Z", "worker")
    ]

    request_fun = fn _ -> {:ok, %{status: 200, body: %{"workflow_runs" => runs}}} end

    assert CancelledRuns.count("b",
             request_fun: request_fun,
             token: "t",
             since: ~U[2026-01-01 00:00:00Z],
             actor: "worker"
           ) == 2
  end
end
