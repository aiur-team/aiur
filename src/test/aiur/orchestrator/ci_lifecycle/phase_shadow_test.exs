defmodule Aiur.Orchestrator.CiLifecycle.PhaseShadowTest do
  use ExUnit.Case, async: true

  alias Aiur.Events.GithubCIPoller.Evaluation
  alias Aiur.GitHub.MergeQueue
  alias Aiur.Issue
  alias Aiur.Orchestrator.CiLifecycle.PhaseShadow

  @enabled %{"enabledAt" => "2026-12-08T00:00:00Z"}
  @queued %{"id" => "MQ1", "state" => "QUEUED"}

  # A classified result as `current_head_result` builds it from the GraphQL
  # batch: the merge-queue observation goes through the real normalization.
  defp result(decision, pending_reason, node \\ %{}) do
    node = Map.merge(%{"isDraft" => false, "reviewDecision" => nil, "mergeable" => "MERGEABLE", "mergeStateStatus" => "CLEAN", "autoMergeRequest" => nil, "mergeQueueEntry" => nil}, node)
    observation = Evaluation.merge_queue_observation(%{"merge_queue" => MergeQueue.normalize_graphql_pull_request(node)})

    %{target: "42", pr_number: 42, head_sha: "abc123", decision: decision, draft?: node["isDraft"], review_decision: node["reviewDecision"], mergeable: node["mergeable"]}
    |> Map.merge(observation)
    |> then(&if(pending_reason, do: Map.put(&1, :pending_reason, pending_reason), else: &1))
  end

  describe "derive/1" do
    test "checks still running are ci-wait" do
      assert PhaseShadow.derive(result(:pending, :check_runs_incomplete)) == "ci-wait"
      assert PhaseShadow.derive(result(:pending, :required_checks_incomplete)) == "ci-wait"
    end

    test "green checks without approval are human-review" do
      assert PhaseShadow.derive(result(:passed, nil, %{"reviewDecision" => "REVIEW_REQUIRED"})) == "human-review"
    end

    test "an approved head in the merge queue is merging" do
      assert PhaseShadow.derive(result(:pending, :merge_queue, %{"reviewDecision" => "APPROVED", "mergeQueueEntry" => @queued})) == "merging"
    end

    test "armed auto-merge on an approved head is merging" do
      assert PhaseShadow.derive(result(:pending, :merge_queue, %{"reviewDecision" => "APPROVED", "autoMergeRequest" => @enabled})) == "merging"
    end

    test "armed auto-merge on a conflicting head is rework" do
      assert PhaseShadow.derive(result(:passed, nil, %{"reviewDecision" => "APPROVED", "autoMergeRequest" => @enabled, "mergeable" => "CONFLICTING"})) == "rework"
    end

    test "a failed or recovering CI lookup derives nothing" do
      for reason <- [:required_checks_unavailable, :ci_cancelled, :ci_not_observed, :ci_recovery, :stale_ci_evidence] do
        assert PhaseShadow.derive(result(:pending, reason)) == nil, inspect(reason)
      end
    end

    test "armed auto-merge without approval is not merging" do
      assert PhaseShadow.derive(result(:passed, nil, %{"autoMergeRequest" => @enabled})) == "human-review"
    end

    test "a failed merge-queue entry is rework" do
      assert PhaseShadow.derive(result(:failed, :merge_queue_failed, %{"reviewDecision" => "APPROVED", "mergeQueueEntry" => %{"id" => "MQ1", "state" => "UNMERGEABLE"}})) == "rework"
    end

    test "anything that needs the author again is rework" do
      cases = [
        result(:pending, :draft_pull_request, %{"isDraft" => true}),
        result(:passed, nil, %{"mergeable" => "CONFLICTING"}),
        result(:passed, nil, %{"reviewDecision" => "CHANGES_REQUESTED"}),
        result(:failed, nil)
      ]

      for case_result <- cases, do: assert(PhaseShadow.derive(case_result) == "rework", inspect(case_result))
    end

    test "results without a full GraphQL observation derive nothing" do
      rest_fallback = Map.drop(result(:passed, nil), [:merge_queue_entry, :auto_merge_request, :merge_state_status])

      assert PhaseShadow.derive(rest_fallback) == nil
      assert PhaseShadow.derive(%{target: "42", pr_number: 42, head_sha: "new", decision: :pending, pending_reason: :head_changed}) == nil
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

    test "reports match and mismatch", %{ref: ref} do
      issues = %{
        "1" => %Issue{id: "1", identifier: "1", state: "ci-wait"},
        "2" => %Issue{id: "2", identifier: "2", state: "human-review"}
      }

      results = [%{result(:pending, :check_runs_incomplete) | target: "1"}, %{result(:failed, nil) | target: "2"}]

      assert PhaseShadow.observe(:state, results, issues) == :state
      assert_received {^ref, %{count: 1}, %{label: "ci-wait", derived: "ci-wait", match?: true}}
      assert_received {^ref, %{count: 1}, %{label: "human-review", derived: "rework", match?: false}}
    end

    test "marks a mismatch persistent only when the previous poll saw the same issue, head, label and phase", %{ref: ref} do
      issues = %{"1" => %Issue{id: "1", state: "human-review"}, "2" => %Issue{id: "2", state: "ci-wait"}}
      red = fn target -> %{result(:failed, nil) | target: target} end

      # Poll 1: both disagree for the first time.
      state = PhaseShadow.observe(%{ci_lifecycle: %{}}, [red.("1"), red.("2")], issues)
      assert_received {^ref, _, %{label: "human-review", match?: false, persistent?: false}}
      assert_received {^ref, _, %{label: "ci-wait", match?: false, persistent?: false}}

      # Poll 2: #1 is unchanged; #2 has a new head, so its mismatch is new again.
      state = PhaseShadow.observe(state, [red.("1"), %{red.("2") | head_sha: "def456"}], issues)
      assert_received {^ref, _, %{label: "human-review", match?: false, persistent?: true}}
      assert_received {^ref, _, %{label: "ci-wait", match?: false, persistent?: false}}

      # Poll 3: the label caught up for #1, so a later disagreement starts over.
      state = PhaseShadow.observe(state, [red.("1")], %{"1" => %Issue{id: "1", state: "rework"}})
      assert_received {^ref, _, %{label: "rework", match?: true}}
      PhaseShadow.observe(state, [red.("1")], issues)
      assert_received {^ref, _, %{label: "human-review", match?: false, persistent?: false}}
    end

    test "skips issues outside the pull-request phases and results it cannot derive", %{ref: ref} do
      issues = %{"1" => %Issue{id: "1", state: "in-progress"}, "2" => %Issue{id: "2", state: "ci-wait"}}
      results = [%{result(:passed, nil) | target: "1"}, %{target: "2", error: :timeout}, %{result(:passed, nil) | target: "3"}, %{decision: :passed}]

      assert PhaseShadow.observe(:state, results, issues) == :state
      refute_received {^ref, _measurements, _metadata}
    end
  end
end
