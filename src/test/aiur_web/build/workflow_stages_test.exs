defmodule AiurWeb.Build.WorkflowStagesTest do
  use ExUnit.Case, async: true

  alias AiurWeb.Build.WorkflowStages

  defp instance(identifier, current, workflow \\ "request-ladder"),
    do: %{"ticket" => %{"id" => "I_" <> identifier, "identifier" => identifier}, "workflow" => workflow, "finished" => current == [], "current" => current}

  test "a request-ladder instance keys its current stage by the Build node id, with the send-back source" do
    instances = [
      instance("801", [%{"attempt" => "a", "stage" => "mock", "lane" => "request", "round" => 2, "status" => "ready", "returned_from" => "prototype_review"}]),
      instance("802", [%{"attempt" => "b", "stage" => "implementation_review", "lane" => "request", "round" => 1, "status" => "waiting"}]),
      instance("803", [])
    ]

    assert WorkflowStages.normalize({:ok, instances}) == %{
             state: "ok",
             tickets: %{
               "801" => [%{stage: "mock", status: "ready", workflow: "request-ladder", round: 2, returned_from: "prototype_review"}],
               "802" => [%{stage: "implementation_review", status: "waiting", workflow: "request-ladder", round: 1, returned_from: nil}]
             }
           }
  end

  test "an entry whose status the engine did not name is unknown, never a stage" do
    current = [
      %{"stage" => "mock", "status" => "superseded", "round" => 1},
      %{"stage" => "mock", "round" => 1},
      %{"status" => "ready"}
    ]

    assert %{state: "ok", tickets: %{"801" => entries}} = WorkflowStages.normalize({:ok, [instance("801", current)]})
    assert entries == List.duplicate(%{stage: nil, status: "unknown"}, 3)
  end

  test "an engine that cannot be read is unavailable, not an empty list" do
    for reply <- [{:error, :workflow_engine_unavailable}, {:exit, :noproc}, {:ok, %{"not" => "a list"}}, nil] do
      assert WorkflowStages.normalize(reply) == %{state: "unavailable", tickets: %{}}
    end

    assert WorkflowStages.normalize({:ok, []}) == %{state: "ok", tickets: %{}}
  end
end
