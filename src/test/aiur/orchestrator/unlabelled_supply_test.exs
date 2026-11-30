defmodule Aiur.Orchestrator.UnlabelledSupplyTest do
  use Aiur.TestSupport

  alias Aiur.AlertFeed
  alias Aiur.GitHub.{OpenIssueListing, OpenIssueSnapshot}
  alias Aiur.Issue
  alias Aiur.Orchestrator.{DispatchOutcome, State}

  @topic "system.dispatch.unlabelled_supply"

  setup do
    path = Workflow.workflow_file_path()
    original = File.read!(path)
    write_workflow_file!(path, tracker_kind: "github", tracker_repo: "owner/supply", tracker_label_prefix: "nuc")
    OpenIssueSnapshot.reset()
    on_exit(&OpenIssueSnapshot.reset/0)
    on_exit(fn -> File.write!(path, original) end)
    :ok
  end

  test "a completed poll with free slots names only unlabelled open work" do
    rows = [
      issue("234", "Untriaged", ["priority:1"]),
      issue("345", "Queued", ["agent:todo"]),
      issue("352", "Custom tracker label", ["nuc:todo"]),
      issue("456", "Planning root", ["build-order"]),
      issue("567", "Tracking issue", ["epic"]),
      issue("678", "Meta epic: Tracking issue", []),
      %{issue("789", "Unmarked parent", []) | sub_issues: [%{id: "234"}]}
    ]

    state = %State{max_concurrent_agents: 3, effective_concurrent_agents: 3}
    snapshot = Aiur.Project.via(OpenIssueSnapshot)
    assert :ok = :sys.suspend(snapshot)

    try do
      assert :ok = OpenIssueListing.record("owner", "supply", rows, DateTime.utc_now())
      DispatchOutcome.record(state, state, [], fn _ -> :ok end)
      refute AlertFeed.active_system_attention?(@topic)
    after
      :sys.resume(snapshot)
    end

    :sys.get_state(snapshot)
    DispatchOutcome.record(state, state, [], fn _ -> :ok end)

    assert [%{"message" => "Open tickets without an agent:* label (1): #234. See the aiur-run skill."}] =
             Enum.filter(AlertFeed.list(needs_attention: true), &(&1["topic"] == @topic))

    assert :ok = :sys.suspend(snapshot)

    try do
      assert :ok = OpenIssueListing.record("owner", "supply", rows, DateTime.utc_now())
      assert {:ok, ["234"]} = OpenIssueSnapshot.fetch_unlabelled("owner", "supply", 60_000, "nuc")
      assert :ok = OpenIssueListing.record("owner", "supply", tl(rows), DateTime.utc_now())
      assert :none = OpenIssueSnapshot.fetch_unlabelled("owner", "supply", 60_000, "nuc")
    after
      :sys.resume(snapshot)
    end

    :sys.get_state(snapshot)
    DispatchOutcome.record(state, state, [], fn _ -> :ok end)
    refute AlertFeed.active_system_attention?(@topic)
  end

  defp issue(id, title, labels), do: %Issue{id: id, identifier: "supply##{id}", title: title, labels: labels}
end
