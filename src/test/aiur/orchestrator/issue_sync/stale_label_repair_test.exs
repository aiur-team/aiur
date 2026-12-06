defmodule Aiur.Orchestrator.IssueSync.StaleLabelRepairTest do
  use Aiur.TestSupport

  import Aiur.IssueSyncTestSupport

  alias Aiur.Orchestrator.IssueSync.StaleLabelRepair

  defp run(issue) do
    parent = self()

    StaleLabelRepair.repair([issue],
      prefix: "agent",
      remove_label_fun: fn id, label ->
        send(parent, {:removed, id, label})
        :ok
      end
    )
  end

  test "drops agent:parked from a rework ticket" do
    i = %{issue("1", "rework") | state_labels: ["rework"], labels: ["agent:rework", "agent:parked"], parked: true}
    assert [healed] = run(i)
    assert_received {:removed, "its-everdred/aiur#1", "agent:parked"}
    assert healed.labels == ["agent:rework"]
    refute healed.parked
  end

  test "drops retired agent:body-fix on any ticket" do
    i = %{issue("2", "in-progress") | state_labels: ["in-progress"], labels: ["agent:in-progress", "agent:body-fix"]}
    assert [healed] = run(i)
    assert_received {:removed, _, "agent:body-fix"}
    assert healed.labels == ["agent:in-progress"]
  end

  test "keeps a deliberate park on a non-rework ticket" do
    i = %{issue("3", "todo") | state_labels: ["todo"], labels: ["agent:todo", "agent:parked"], parked: true}
    assert [healed] = run(i)
    refute_received {:removed, _, _}
    assert healed.parked
  end
end
