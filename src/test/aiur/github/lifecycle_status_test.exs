defmodule Aiur.GitHub.LifecycleStatusTest do
  use Aiur.TestSupport

  alias Aiur.GitHub.{Issues, LabelNames, Labels}

  # Every legacy state, marker and reason label, with the status it reads as
  # when it is the only label, and when it accompanies a `todo` state (#8626).
  @old_labels %{
    "todo" => {"open", "open"},
    "rework" => {"open", nil},
    "in-progress" => {"in_progress", nil},
    "ci-wait" => {"in_progress", nil},
    "human-review" => {"in_progress", nil},
    "merging" => {"in_progress", nil},
    "error" => {"blocked", nil},
    "budget-exhausted" => {"deferred", nil},
    "done" => {"closed", nil},
    "cancelled" => {"closed", nil},
    "paused" => {"deferred", "deferred"},
    "parked" => {"deferred", "deferred"},
    "queued" => {"deferred", "deferred"},
    "executor:kevin" => {"deferred", "in_progress"},
    "watch" => {"deferred", "open"},
    "rate-limit-fallback" => {"deferred", "open"},
    "premise-changed" => {"deferred", "open"},
    "conversation" => {"deferred", "open"},
    "body-fix" => {"deferred", "open"},
    "merge-queued" => {"deferred", "open"},
    "ci-red" => {"deferred", "open"},
    "paused-usage-limit" => {"deferred", "open"},
    "paused-decision" => {"deferred", "open"},
    "paused-agent" => {"deferred", "open"},
    "retrying" => {"deferred", "open"},
    "blocked" => {"deferred", "open"},
    "handed-off" => {"deferred", "open"}
  }

  test "every old state, marker and reason label maps to one Beads status" do
    vocabulary =
      Labels.state_suffixes() ++
        Enum.map(LabelNames.marker_labels("sym") ++ LabelNames.retired_labels("sym"), &String.replace_prefix(&1, "sym:", "")) ++
        LabelNames.reason_modifier_suffixes() ++ ["executor:kevin"]

    assert Enum.sort(Map.keys(@old_labels)) == Enum.sort(Enum.uniq(vocabulary))

    for {suffix, {alone, with_todo}} <- @old_labels do
      assert normalize("open", ["sym:" <> suffix]).lifecycle_status == alone, suffix

      if with_todo do
        assert normalize("open", ["sym:todo", "sym:" <> suffix]).lifecycle_status == with_todo, suffix
      end
    end

    for hold <- ~w(needs-triage human:todo), do: assert(normalize("open", ["sym:todo", hold]).lifecycle_status == "deferred")
    assert normalize("open", ["sym:canceled"]).lifecycle_status == "closed"
  end

  test "an Executor hold claims a ready ticket and leaves other statuses alone" do
    assert normalize("open", ["sym:rework", "sym:executor:kevin"]).lifecycle_status == "in_progress"
    assert normalize("open", ["sym:error", "sym:executor:kevin"]).lifecycle_status == "blocked"
    assert normalize("open", ["sym:todo", "sym:parked", "sym:executor:kevin"]).lifecycle_status == "deferred"
    assert normalize("open", ["sym:todo", "nuc:executor:kevin"]).lifecycle_status == "open"
  end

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
