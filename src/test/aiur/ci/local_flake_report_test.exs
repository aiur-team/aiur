defmodule Aiur.CI.LocalFlakeReportTest do
  use Aiur.TestSupport

  alias Aiur.CI.{FlakeRepairHandoff, LocalFlakeReport}
  alias Aiur.Issue

  @head String.duplicate("a", 40)
  @other_head String.duplicate("b", 40)
  @identity "LocalTest :: connection"

  setup do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "test-org/test-repo")
    root = Aiur.TestSupport.tmp_root!("local_flake_report")
    File.mkdir_p!(root)
    parent = self()

    request = fn
      %{method: :post, url: "https://api.github.com/graphql", body: %{"variables" => %{number: 12}}} ->
        {:ok, %{status: 200, body: %{"data" => %{"repository" => %{"pullRequest" => %{"state" => "OPEN", "headRefOid" => @head}}}}}}

      %{method: :get, url: "https://api.github.com/search/issues?" <> _} ->
        {:ok, %{status: 200, body: %{"items" => []}}}

      %{method: :post, url: "https://api.github.com/repos/test-org/test-repo/issues", body: body} ->
        send(parent, {:created, body})
        {:ok, %{status: 201, body: %{"number" => 81}}}
    end

    fetch_pr = fn number -> {:ok, %{"number" => number, "state" => "open", "head" => %{"sha" => @head}}} end

    opts = [
      journal_path: Path.join(root, "landing.json"),
      token: "test-token",
      request_fun: request,
      ci_recovery_enabled: true,
      ci_recovery_max_per_head: 2,
      flake_repair_passes: 3,
      open_pr_fetcher: fn "81" -> fetch_pr.(12) end
    ]

    %{opts: opts}
  end

  test "records a local same-input pass through the shared recorder", %{opts: opts} do
    failed = run(1, "failure")
    assert {:ok, :retry} = submit([failed], opts)
    assert {:ok, :suspected_flake} = submit([failed, run(2, "success")], opts)
    assert_received {:created, %{"title" => "Flaky test: " <> @identity, "body" => body}}
    assert body =~ "Run: local-61"
    assert body =~ "Inputs unchanged: yes"
  end

  test "an exhausted retry remains red and a new-head pass is ordinary", %{opts: opts} do
    assert {:ok, :failed} = submit(for(n <- 1..3, do: run(n, "failure")), opts)
    assert {:ok, :passed} = submit([Map.put(run(1, "failure"), "head", @other_head), run(2, "success")], opts)
    assert {:ok, :passed} = submit([run(1, "failure"), Map.put(run(2, "success"), "inputs", "deps-v2")], opts)
    assert {:error, :pr_head_changed_or_closed} = submit([Map.put(run(1, "success"), "head", @other_head)], opts)
    refute_received {:created, _}
  end

  test "repair handoff requires three consecutive executions on its current head", %{opts: opts} do
    assert {:ok, :suspected_flake} = submit([run(1, "failure"), run(2, "success")], opts)
    issue = %Issue{identifier: "81", labels: ["flake"]}
    assert {:refused, :flake_repair_evidence_missing, _} = FlakeRepairHandoff.check(issue, "ci-wait", opts)

    assert {:error, :unverified_flake_repair} = submit([run(1, "success"), run(2, "failure"), run(3, "success")], opts, 81)
    assert {:error, :unverified_flake_repair} = submit([run(1, "success"), run(3, "success"), run(4, "success")], opts, 81)
    assert {:error, :invalid_ci_report} = submit([Map.put(run(1, "success"), "executed", false)], opts, 81)
    assert {:ok, :repair_verified} = submit(for(n <- 3..5, do: run(n, "success")), opts, 81)
    assert :allow = FlakeRepairHandoff.check(issue, "ci-wait", opts)

    advanced = Keyword.put(opts, :open_pr_fetcher, fn "81" -> {:ok, %{"number" => 12, "head" => %{"sha" => @other_head}}} end)
    assert {:refused, :flake_repair_evidence_missing, _} = FlakeRepairHandoff.check(issue, "human-review", advanced)
  end

  defp run(attempt, verdict), do: %{"head" => @head, "inputs" => "deps-v1", "run" => "local-61", "attempt" => attempt, "verdict" => verdict, "executed" => true}

  defp submit(attempts, opts, repair \\ nil) do
    LocalFlakeReport.submit(Jason.encode!(%{pr: 12, test: @identity, attempts: attempts, repair_issue: repair}), opts)
  end
end
