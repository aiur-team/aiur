defmodule Aiur.Orchestrator.CiLifecycle.RedReviewTest do
  use Aiur.TestSupport

  import Aiur.CiLifecycleTestSupport

  alias Aiur.Orchestrator.State

  setup :ci_lifecycle_setup

  defp red(head, name \\ "ci gate", result \\ "failure"),
    do: %{decision: :failed, head_sha: head, pr_number: 99, failures: [%{name: name, result: result, url: "https://example.test/log"}]}

  test "a human-review ticket with a red required check moves to rework" do
    identifier = unique_identifier("red-human-review")
    recorder = start_recorder()
    issue = issue(identifier, "human-review")
    state = running_state(issue, recorder, :paused, paused_reason: :ci_wait)

    next = poll_ci(state, issue, red("red-head"))
    sync_recorder(recorder)

    assert_received {:recorded, _position, {:tracker_update, ^identifier, "rework", [expected_state: "human-review"]}}
    assert next.running[identifier].issue.state == "rework"
  end

  test "a ci-wait ticket whose required gate finished skipped moves to rework" do
    identifier = unique_identifier("skipped-ci-wait")
    recorder = start_recorder()
    issue = issue(identifier, "ci-wait")
    state = running_state(issue, recorder, :paused, paused_reason: :ci_wait)

    next = poll_ci(state, issue, red("skipped-head", "ci gate", "skipped"))
    sync_recorder(recorder)

    assert_received {:recorded, _position, {:tracker_update, ^identifier, "rework", [expected_state: "ci-wait"]}}
    assert next.running[identifier].issue.state == "rework"
  end

  test "a still-running or green human-review PR is unaffected" do
    identifier = unique_identifier("green-human-review")
    recorder = start_recorder()
    issue = issue(identifier, "human-review")
    state = running_state(issue, recorder, :paused, paused_reason: :ci_wait)

    green = poll_ci(state, issue, %{decision: :passed, head_sha: "green-head", pr_number: 99, failures: []})
    sync_recorder(recorder)

    refute_received {:recorded, _position, {:tracker_update, ^identifier, "rework", _opts}}
    assert green.running[identifier].issue.state == "human-review"
  end

  test "the same red head bounces at most the limit and then raises one attention" do
    identifier = unique_identifier("bounce-limit")
    recorder = start_recorder()
    issue = issue(identifier, "human-review")
    state = running_state(issue, recorder, :paused, paused_reason: :ci_wait)
    limit = State.rework_attempt_limit()

    state = %{state | rework_attempts: %{{identifier, "same-head"} => limit}}
    next = poll_ci(state, issue, red("same-head"))
    sync_recorder(recorder)

    refute_received {:recorded, _position, {:tracker_update, ^identifier, "rework", _opts}}
    assert next.running[identifier].issue.state == "human-review"
    assert State.rework_attempt_alerted?(next, identifier, "same-head")
  end
end
