defmodule Aiur.GitHub.LifecycleStatusTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.Issues

  test "reads legacy issue labels as Beads statuses while keeping the operational phase" do
    for {label, status, category, phase} <- [
          {"todo", "open", "active", "todo"},
          {"rework", "open", "active", "rework"},
          {"in-progress", "in_progress", "wip", "in-progress"},
          {"ci-wait", "in_progress", "wip", "ci-wait"},
          {"human-review", "in_progress", "wip", "human-review"},
          {"merging", "in_progress", "wip", "merging"},
          {"error", "blocked", "wip", "error"},
          {"budget-exhausted", "deferred", "frozen", "budget-exhausted"},
          {"done", "closed", "done", "done"},
          {"cancelled", "closed", "done", "cancelled"},
          {"canceled", "closed", "done", "cancelled"},
          {"paused", "deferred", "frozen", nil},
          {"parked", "deferred", "frozen", nil},
          {"queued", "deferred", "frozen", nil},
          {"blocked", "deferred", "frozen", nil}
        ] do
      issue = normalize("open", ["sym:" <> label])
      assert {issue.lifecycle_status, issue.lifecycle_category, issue.state} == {status, category, phase}, label
    end
  end

  test "reads canonical labels and preserves hold and closure evidence" do
    for {status, category} <- [
          {"open", "active"},
          {"in_progress", "wip"},
          {"blocked", "wip"},
          {"deferred", "frozen"},
          {"closed", "done"}
        ] do
      issue = normalize("open", ["status:" <> status])
      assert {issue.lifecycle_status, issue.lifecycle_category} == {status, category}
      refute issue.dispatch_authorized?
    end

    assert normalize("open", ["sym:todo", "sym:parked"]).lifecycle_status == "deferred"
    assert normalize("closed", ["sym:todo", "status:open"]).lifecycle_status == "closed"
    assert normalize("open", ["status:open", "status:in_progress"]).lifecycle_status == nil
    assert normalize("open", ["human:todo"]).lifecycle_status == "deferred"
  end

  test "does not infer a backlog status from missing local workflow labels on a foreign ticket" do
    foreign = normalize("open", ["nuc:human-review", "priority:1"])
    assert {foreign.lifecycle_status, foreign.lifecycle_category, foreign.state} == {nil, nil, nil}
    assert normalize("open", ["priority:1"]).lifecycle_status == "deferred"
  end

  defp normalize(state, labels) do
    payload = %{"number" => 1, "state" => state, "labels" => Enum.map(labels, &%{"name" => &1})}
    Issues.normalize_issue(payload, "owner", "repo", "sym")
  end
end
