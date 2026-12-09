defmodule Aiur.Orchestrator.StaleVerdictInputTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentQueue
  alias Aiur.AgentQueueStore
  alias Aiur.Orchestrator.StaleVerdictInput

  test "drops a comment created before the newest correlated verdict" do
    queue = verdict_queue()
    stale_comment = %{comment: %{created_at: DateTime.add(DateTime.utc_now(), -2, :second) |> DateTime.to_iso8601()}}
    current_comment = %{comment: %{created_at: DateTime.add(DateTime.utc_now(), 2, :second) |> DateTime.to_iso8601()}}

    assert StaleVerdictInput.stale?(queue, "MT-8065", stale_comment)
    refute StaleVerdictInput.stale?(queue, "MT-8065", current_comment)
  end

  test "does not treat an ordinary operator message as a verdict" do
    {queue, _item} =
      AgentQueue.operator_message("MT-8065", "ordinary message")
      |> then(&AgentQueueStore.enqueue(AgentQueueStore.new(), &1))

    comment = %{comment: %{created_at: DateTime.add(DateTime.utc_now(), -2, :second) |> DateTime.to_iso8601()}}

    refute StaleVerdictInput.stale?(queue, "MT-8065", comment)
  end

  test "keeps an older comment that was edited after the verdict" do
    queue = verdict_queue()

    edited_comment = %{
      comment: %{
        "created_at" => DateTime.add(DateTime.utc_now(), -2, :second) |> DateTime.to_iso8601(),
        "updated_at" => DateTime.add(DateTime.utc_now(), 2, :second) |> DateTime.to_iso8601()
      }
    }

    refute StaleVerdictInput.stale?(queue, "MT-8065", edited_comment)
  end

  defp verdict_queue do
    AgentQueue.operator_message("MT-8065", "creator verdict",
      action_id: "action-1",
      correlation: %{decision_id: "decision-1", action_id: "action-1"},
      persist_across_restart?: true
    )
    |> then(&AgentQueueStore.enqueue(AgentQueueStore.new(), &1))
    |> elem(0)
  end
end
