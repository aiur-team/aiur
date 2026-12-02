defmodule Aiur.Orchestrator.CiLifecycle.ReviewHandoffEvidenceTest do
  use Aiur.TestSupport

  import Aiur.CiLifecycleTestSupport

  alias Aiur.Orchestrator.CiLifecycle

  setup :ci_lifecycle_setup

  test "green CI cannot hand a stale ready head to human review" do
    isolate_ready_ledger()
    identifier = unique_identifier("ci-stale-tested-head")
    topic = "ticket.#{identifier}.pr.ready_for_review"
    recorder = start_recorder(topic)
    issue = issue(identifier, "ci-wait")
    tested_head = String.duplicate("a", 40)
    head = String.duplicate("b", 40)

    state =
      issue
      |> running_state(recorder, :paused, paused_reason: :ci_wait)
      |> CiLifecycle.pause_issue_for_ci_wait(issue)

    result = %{
      decision: :passed,
      head_sha: head,
      pr_number: 945,
      draft?: false,
      review_decision: "REVIEW_REQUIRED",
      reviewed_head?: false,
      pr_body: "## Local tests\n\nPolicy: partial\nTested head: #{tested_head}\nBase: main @ #{tested_head}\nSelection: focused\n- `mix test` -> passed\n"
    }

    next = poll_ci(state, issue, result)
    sync_recorder(recorder)
    refute_received {:recorded, _position, {:tracker_update, ^identifier, "human-review", _opts}}
    refute_received {:recorded, _position, {:event, %{topic: ^topic}}}
    assert next.running[identifier].issue.state == "ci-wait"

    fresh_body = String.replace(result.pr_body, "Tested head: #{tested_head}", "Tested head: #{head}")
    next = poll_ci(next, issue, %{result | pr_body: fresh_body})
    sync_recorder(recorder)
    assert_received {:recorded, _position, {:tracker_update, ^identifier, "human-review", _opts}}
    assert_received {:recorded, _position, {:event, %{topic: ^topic, pr: %{"head" => %{"sha" => ^head}}}}}
    assert next.running[identifier].issue.state == "human-review"
  end

  defp isolate_ready_ledger do
    path = Aiur.TestSupport.tmp_root!("ci_lifecycle_ready_ledger") <> ".json"
    previous = Application.get_env(:aiur, :pr_ready_ledger_path)
    Application.put_env(:aiur, :pr_ready_ledger_path, path)

    on_exit(fn ->
      if is_nil(previous), do: Application.delete_env(:aiur, :pr_ready_ledger_path), else: Application.put_env(:aiur, :pr_ready_ledger_path, previous)
      Aiur.TestCleanup.rm_rf!(path)
    end)
  end
end
