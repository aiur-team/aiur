defmodule Aiur.Events.GithubCIPoller.SkippedRequiredTest do
  use ExUnit.Case, async: true

  alias Aiur.Events.GithubCIPoller.Evaluation

  @pr %{"head" => %{"sha" => "head"}, "draft" => false}
  @opts [required_checks: {:ok, [%{name: "ci gate", app_id: nil}]}]

  defp run(name, conclusion), do: %{"name" => name, "status" => "completed", "conclusion" => conclusion, "id" => 1, "details_url" => "https://example.test/#{name}"}

  test "a required gate that finished skipped fails the head with its link" do
    runs = [run("test", "success"), run("ci gate", "skipped")]
    result = runs |> Evaluation.evaluate(%{"statuses" => []}) |> Evaluation.enforce_required_checks(runs, %{"statuses" => []}, @pr, @opts)

    assert %{decision: :failed, failures: [%{name: "ci gate", result: "skipped", url: "https://example.test/ci gate"}]} = result
  end

  test "a required gate with no run yet stays pending" do
    runs = [run("test", "success")]
    result = runs |> Evaluation.evaluate(%{"statuses" => []}) |> Evaluation.enforce_required_checks(runs, %{"statuses" => []}, @pr, @opts)

    assert %{decision: :pending, pending_reason: :required_checks_incomplete} = result
  end

  test "a passing required gate stays passed" do
    runs = [run("ci gate", "success")]
    result = runs |> Evaluation.evaluate(%{"statuses" => []}) |> Evaluation.enforce_required_checks(runs, %{"statuses" => []}, @pr, @opts)

    assert %{decision: :passed} = result
  end
end
