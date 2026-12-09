defmodule Aiur.GitHub.CancelledRunsTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.CancelledRuns

  @worker "its.applekid@gmail.com"
  @web_flow "noreply@github.com"

  defp run(workflow, created, updated, conclusion, committer) do
    %{
      "workflow_id" => workflow,
      "created_at" => created,
      "updated_at" => updated,
      "conclusion" => conclusion,
      "triggering_actor" => %{"login" => "its-applekid"},
      "head_commit" => %{"committer" => %{"email" => committer}}
    }
  end

  test "counts only runs a later worker push superseded since the PR opened" do
    # Newest first, as the API returns them; every run has the same triggering login.
    runs = [
      run(2, "2026-01-02T05:00:00Z", "2026-01-02T05:30:00Z", "success", @worker),
      # superseded by the worker push above: counts
      run(2, "2026-01-02T04:00:00Z", "2026-01-02T05:00:01Z", "cancelled", @worker),
      run(1, "2026-01-02T10:00:00Z", "2026-01-02T10:30:00Z", "success", @worker),
      # cancelled by hand at 03:00; the next push came later: does not count
      run(1, "2026-01-02T02:00:00Z", "2026-01-02T03:00:00Z", "cancelled", @web_flow),
      # superseded by the Executor's update-branch merge (GitHub-made commit): does not count
      run(1, "2026-01-02T01:00:00Z", "2026-01-02T02:00:02Z", "cancelled", @worker),
      # superseded by the worker push above: counts
      run(1, "2026-01-02T00:30:00Z", "2026-01-02T01:00:01Z", "cancelled", @worker),
      # before the PR opened: does not count
      run(1, "2025-12-01T00:00:00Z", "2026-01-02T00:30:01Z", "cancelled", @worker)
    ]

    test = self()

    request_fun = fn req ->
      send(test, {:url, req.url})
      {:ok, %{status: 200, body: %{"workflow_runs" => runs}}}
    end

    assert CancelledRuns.count("b", request_fun: request_fun, token: "t", since: ~U[2026-01-01 00:00:00Z]) == 2
    assert_received {:url, url}
    assert url =~ "created=%3E%3D2026-01-01T00%3A00%3A00Z"
    refute url =~ "status=cancelled"
  end
end
