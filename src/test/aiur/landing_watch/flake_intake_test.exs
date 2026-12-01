defmodule Aiur.LandingWatch.FlakeIntakeTest do
  use Aiur.TestSupport

  alias Aiur.LandingWatch.FlakeRecorder

  test "flake creation uses the configured parked label" do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/name", tracker_label_prefix: "nuc")
    parent = self()
    journal = Path.join(System.tmp_dir!(), "flake-intake-#{System.unique_integer([:positive])}.json")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(journal) end)

    request = fn
      %{method: :get, caller: "landing_watch_flake_search"} ->
        {:ok, %{status: 200, body: %{"items" => []}}}

      %{method: :get, caller: caller} when caller in ["ticket_intake_open_issues", "ticket_intake_closed_issues"] ->
        {:ok, %{status: 200, body: []}}

      %{method: :post, caller: "landing_watch_flake_issue", body: body} ->
        send(parent, {:created, body})
        {:ok, %{status: 201, body: %{"number" => 992}}}
    end

    assert :ok =
             FlakeRecorder.record(%{module: "ExampleTest", name: "fails", job: "test", excerpt: "failure"}, %{"id" => 804}, [],
               token: "test-token",
               request_fun: request,
               journal_path: journal,
               alert_emitter: fn _, _ -> :ok end
             )

    assert_received {:created, body}
    assert body["labels"] == ["bug", "needs-triage", "nuc:parked", "flake"]
    assert body["body"] =~ "## Creation review\n\nno match"
  end
end
