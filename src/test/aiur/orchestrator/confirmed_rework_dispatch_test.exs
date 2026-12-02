defmodule Aiur.Orchestrator.ConfirmedReworkDispatchTest do
  use Aiur.TestSupport

  alias Aiur.AgentRunner.DeclaredBlockers
  alias Aiur.Issue
  alias Aiur.Orchestrator.{Dispatcher, State, TrackerTasks}

  test "confirmation before an outstanding rework claim is applied stops dispatch" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "memory", tracker_active_states: ["in-progress", "rework"])
    captured = for key <- [:declared_blockers_path, :memory_tracker_issues], do: {key, Application.fetch_env(:aiur, key)}
    root = Aiur.TestSupport.tmp_root!("confirmed-rework")
    Application.put_env(:aiur, :declared_blockers_path, Path.join(root, "declared-blockers.json"))

    on_exit(fn ->
      Aiur.TestSupport.restore_app_env(captured)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    issue = %Issue{id: "51", identifier: "51", title: "Rework", state: "rework", selected_backend: "codex"}
    Application.put_env(:aiur, :memory_tracker_issues, [issue])
    assert :recorded = DeclaredBlockers.record(issue, "52")
    parent = self()

    pending =
      Dispatcher.do_dispatch_issue(%State{snapshot_key: self(), effective_concurrent_agents: 4}, issue, nil, nil,
        blocked_by_hydrator: &{:ok, &1},
        rework_head_sha: "reviewed-head",
        runner: fn _, _, _ -> send(parent, :started) end
      )

    assert [{ref, %{key: {:rework_claim, "51"}}}] = Map.to_list(pending.tracker_tasks)
    assert :ok = DeclaredBlockers.set_verdict("51", "52", :confirm)
    assert_receive {^ref, :ok}, 1_000
    assert {:handled, held} = TrackerTasks.result(pending, ref, :ok)
    assert held.dispatch_declines[issue.id] == :dependency
    refute Map.has_key?(held.running, issue.id)
    refute MapSet.member?(held.claimed, issue.id)
    refute_received :started
  end
end
