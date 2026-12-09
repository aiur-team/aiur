defmodule Aiur.AgentRunner.RequiredEvidenceTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentRunner.{RequiredEvidence, ReworkHandoffGuard}
  alias Aiur.Issue

  @head String.duplicate("a", 40)
  @required %{"role:design" => ["parity-report", "check:design-parity"]}

  defp runs(conclusion), do: fn @head -> {:ok, %{check_runs: [%{"name" => "design-parity", "conclusion" => conclusion}], commit_status: %{}}} end

  defp report(dir, body) do
    path = Path.join(dir, ".aiur/evidence/parity-report.json")
    File.mkdir_p!(Path.dirname(path))
    File.write!(path, body)
  end

  defp opts(extra \\ []), do: Keyword.merge([required_evidence: @required, ci_status_fetcher: runs("success")], extra)

  @tag :tmp_dir
  test "passing report and check allow", %{tmp_dir: dir} do
    report(dir, ~s({"pass": true}))
    assert :ok = RequiredEvidence.check(["role:design"], dir, @head, opts())
  end

  @tag :tmp_dir
  test "missing report names the path", %{tmp_dir: dir} do
    assert {:missing, [msg]} = RequiredEvidence.check(["role:design"], dir, @head, opts())
    assert msg =~ ".aiur/evidence/parity-report.json"
  end

  @tag :tmp_dir
  test "pass false and failed check are refused", %{tmp_dir: dir} do
    report(dir, ~s({"pass": false}))
    assert {:missing, [report_msg, check_msg]} = RequiredEvidence.check(["role:design"], dir, @head, opts(ci_status_fetcher: runs("failure")))
    assert report_msg =~ "does not report"
    assert check_msg =~ "check:design-parity"
  end

  @tag :tmp_dir
  test "unlabelled ticket is unaffected", %{tmp_dir: dir} do
    assert :ok = RequiredEvidence.check(["bug"], dir, @head, opts())
  end

  @tag :tmp_dir
  test "an evidence-waived label waives only that item", %{tmp_dir: dir} do
    labels = ["role:design", "evidence-waived:parity-report"]
    assert {:missing, [msg]} = RequiredEvidence.check(labels, dir, @head, opts(ci_status_fetcher: runs("failure")))
    assert msg =~ "check:design-parity"
  end

  @tag :tmp_dir
  test "handoff to human-review is refused, ci-wait is not", %{tmp_dir: dir} do
    issue = %Issue{id: "g", identifier: "9", state: "in-progress", labels: ["role:design"]}
    pr = %{"number" => 9, "head" => %{"sha" => @head}, "body" => "x", "base" => %{"repo" => %{"full_name" => "o/r"}}}
    o = opts(open_pr_fetcher: fn _ -> {:ok, pr} end)

    assert {:refused, :required_evidence_missing, msg} = ReworkHandoffGuard.evidence_blockers(issue, "human-review", dir, o)
    assert msg =~ "parity-report"
    assert :allow = ReworkHandoffGuard.evidence_blockers(issue, "ci-wait", dir, o)
  end

  test "with no workspace the report is skipped but the PR check still gates" do
    assert :ok = RequiredEvidence.check(["role:design"], nil, @head, opts())
    assert {:missing, [msg]} = RequiredEvidence.check(["role:design"], nil, @head, opts(ci_status_fetcher: runs("failure")))
    assert msg =~ "check:design-parity"
  end
end
