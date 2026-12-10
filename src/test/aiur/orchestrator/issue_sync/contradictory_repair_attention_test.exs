defmodule Aiur.Orchestrator.IssueSync.ContradictoryRepairAttentionTest do
  # Global alert ledger requires a synchronous case.
  use Aiur.TestSupport

  import Aiur.IssueSyncTestSupport

  alias Aiur.AlertFeed
  alias Aiur.AlertLedger
  alias Aiur.Orchestrator.IssueSync
  alias Aiur.Orchestrator.State

  for {labels, winner} <- [
        {["in-progress", "rework"], "rework"},
        {["rework", "human-review"], "rework"},
        {["todo", "rework"], "todo"},
        {["ci-wait", "rework"], "rework"}
      ] do
    test "repairing #{Enum.join(labels, "+")} to #{winner} raises one attention naming the repair" do
      dual = %{issue("repair-#{unquote(winner)}-#{System.unique_integer([:positive])}", nil) | state_labels: unquote(labels)}

      {_state, [healed]} = IssueSync.reconcile_contradictory_state_labels(%State{}, [dual], fn _id, _target -> :ok end)
      assert healed.state == unquote(winner)

      topic = "ticket.#{dual.identifier}.contradictory_labels_repaired"
      alerts = Enum.filter(AlertFeed.list(ledger_paths: [AlertLedger.path()], needs_attention: true), &(&1["topic"] == topic))
      assert [alert] = alerts
      assert alert["message"] =~ Enum.join(unquote(labels), "+")
      assert alert["message"] =~ unquote(winner)
    end
  end

  test "a failed repair write raises no repair attention" do
    dual = %{issue("repair-fail-#{System.unique_integer([:positive])}", nil) | state_labels: ["in-progress", "rework"]}
    IssueSync.reconcile_contradictory_state_labels(%State{}, [dual], fn _id, _target -> {:error, :boom} end)
    topic = "ticket.#{dual.identifier}.contradictory_labels_repaired"
    refute Enum.any?(AlertFeed.list(ledger_paths: [AlertLedger.path()], needs_attention: true), &(&1["topic"] == topic))
  end
end
