defmodule Aiur.LandingWatch.FlakeIntakeTest do
  use Aiur.TestSupport

  alias Aiur.CI.FlakePolicy
  alias Aiur.LandingWatch.FlakeRecorder

  test "suspected flake creation keeps its marker and records the reason without intake lookup" do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/name", tracker_label_prefix: "nuc")
    parent = self()
    journal = Path.join(System.tmp_dir!(), "flake-intake-#{System.unique_integer([:positive])}.json")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(journal) end)

    request = fn
      %{method: :get, caller: "landing_watch_flake_search"} ->
        {:ok, %{status: 200, body: %{"items" => []}}}

      %{method: :post, caller: "landing_watch_flake_issue", body: body} ->
        send(parent, {:created, body})
        {:ok, %{status: 201, body: %{"number" => 992}}}
    end

    failed = %{"head" => String.duplicate("a", 40), "inputs" => "runner", "run" => 804, "attempt" => 1}
    passed = %{failed | "attempt" => 2}

    assert :ok =
             FlakeRecorder.record_suspected("ExampleTest :: fails", failed, passed, nil,
               token: "test-token",
               request_fun: request,
               lookup: fn _ -> {:error, :unavailable} end,
               journal_path: journal
             )

    assert_received {:created, body}
    assert body["labels"] == ["bug", "needs-triage", "nuc:parked", "flake"]
    assert String.starts_with?(body["body"], FlakePolicy.suspected_marker())
    refute body["body"] =~ "AIUR_RUN_QUARANTINED"
    assert body["body"] =~ "## Creation review\n\nExisting flakes cover different tests than"
  end
end
