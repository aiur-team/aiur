defmodule Aiur.AgentTools.WorkflowStageTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentTools.WorkflowStage
  alias Aiur.WorkflowEngine.WorkerStage

  defp run(arguments, opts \\ [workflow_stage: fn params -> {:ok, params} end]) do
    %{"success" => success, "output" => output} = WorkflowStage.execute("aiur_workflow_stage", arguments, opts)
    {success, Jason.decode!(output)}
  end

  test "malformed arguments are invalid arguments, not an unavailable engine" do
    assert {false, %{"error" => "invalid_arguments"}} = run("show")
    assert {false, %{"error" => "invalid_arguments", "message" => "output must be an object"}} = run(%{"operation" => "complete", "output" => "done"})
    assert {true, %{"op" => "complete", "output" => %{"artifact" => "m"}}} = run(%{"operation" => "complete", "output" => %{"artifact" => "m"}})
    assert {false, %{"error" => "workflow_engine_unavailable"}} = run(%{"operation" => "show"}, [])
  end

  test "a hung engine bounds the first-turn read and names the stages as unavailable" do
    hung = spawn_link(fn -> receive do: (:stop -> :ok) end)
    {elapsed, prompt} = :timer.tc(fn -> WorkerStage.prompt("801", hung) end, :millisecond)

    assert prompt =~ "workflow stages are unavailable"
    assert elapsed < 5_000
  end
end
