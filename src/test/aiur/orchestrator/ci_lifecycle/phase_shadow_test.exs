defmodule Aiur.Orchestrator.CiLifecycle.PhaseShadowTest do
  use ExUnit.Case, async: true

  alias Aiur.Issue
  alias Aiur.Orchestrator.CiLifecycle.PhaseShadow

  defp result(overrides) do
    Map.merge(%{target: "42", head_sha: "abc123", decision: :passed, draft?: false, review_decision: nil, mergeable: "MERGEABLE"}, Map.new(overrides))
  end

  describe "derive/1" do
    test "pending checks on a ready head are ci-wait" do
      assert PhaseShadow.derive(result(decision: :pending)) == "ci-wait"
    end

    test "green checks without approval are human-review" do
      assert PhaseShadow.derive(result(decision: :passed, review_decision: "REVIEW_REQUIRED")) == "human-review"
    end

    test "a merge queue entry is merging even while checks run" do
      assert PhaseShadow.derive(result(decision: :pending, merge_queue_entry: %{"id" => "MQ1", "state" => "QUEUED"})) == "merging"
    end

    test "armed auto-merge on an approved green head is merging" do
      assert PhaseShadow.derive(result(review_decision: "APPROVED", auto_merge_request: %{"enabledAt" => "2026-12-08T00:00:00Z"})) == "merging"
    end

    test "armed auto-merge without approval is not merging" do
      assert PhaseShadow.derive(result(auto_merge_request: %{"enabledAt" => "2026-12-08T00:00:00Z"})) == "human-review"
    end

    test "anything that needs the author again is rework" do
      for overrides <- [[draft?: true], [mergeable: "CONFLICTING"], [review_decision: "CHANGES_REQUESTED"], [decision: :failed]] do
        assert PhaseShadow.derive(result(overrides)) == "rework", inspect(overrides)
      end
    end

    test "results that do not describe a current head derive nothing" do
      assert PhaseShadow.derive(result(decision: :pending, pending_reason: :head_changed)) == nil
      assert PhaseShadow.derive(%{target: "42", decision: :pending, pending_reason: :open_pr_not_yet_visible}) == nil
      assert PhaseShadow.derive(%{target: "42", error: :timeout}) == nil
    end
  end

  describe "observe/3" do
    setup do
      ref = make_ref()
      parent = self()
      handler = "phase-shadow-test-#{inspect(ref)}"

      :telemetry.attach(handler, PhaseShadow.event(), fn _event, measurements, metadata, _config -> send(parent, {ref, measurements, metadata}) end, nil)
      on_exit(fn -> :telemetry.detach(handler) end)
      {:ok, ref: ref}
    end

    test "reports match and mismatch without changing state", %{ref: ref} do
      issues = %{
        "1" => %Issue{id: "1", identifier: "1", state: "ci-wait"},
        "2" => %Issue{id: "2", identifier: "2", state: "human-review"}
      }

      results = [result(target: "1", decision: :pending), result(target: "2", decision: :failed)]

      assert PhaseShadow.observe(:state, results, issues) == :state
      assert_received {^ref, %{count: 1}, %{label: "ci-wait", derived: "ci-wait", match?: true}}
      assert_received {^ref, %{count: 1}, %{label: "human-review", derived: "rework", match?: false}}
    end

    test "skips issues outside the pull-request phases and results it cannot derive", %{ref: ref} do
      issues = %{"1" => %Issue{id: "1", state: "in-progress"}, "2" => %Issue{id: "2", state: "ci-wait"}}
      results = [result(target: "1"), %{target: "2", error: :timeout}, result(target: "3")]

      assert PhaseShadow.observe(:state, results, issues) == :state
      refute_received {^ref, _measurements, _metadata}
    end
  end
end
