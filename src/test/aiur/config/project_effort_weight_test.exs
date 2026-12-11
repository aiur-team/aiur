defmodule Aiur.Config.ProjectEffortWeightTest do
  use ExUnit.Case, async: true

  alias Aiur.Config.Schema

  test "parses a positive project weight and defaults to one" do
    assert {:ok, defaults} = Schema.parse(%{})
    assert defaults.build_queue.project_effort_weight == 1
    assert {:ok, null_settings} = Schema.parse(%{"build_queue" => %{"project_effort_weight" => nil}})
    assert null_settings.build_queue.project_effort_weight == 1
    assert {:ok, other_settings} = Schema.parse(%{"build_queue" => %{"enabled" => false}})
    assert other_settings.build_queue.project_effort_weight == 1
    assert {:ok, settings} = Schema.parse(%{"build_queue" => %{"project_effort_weight" => 7}})
    assert settings.build_queue.project_effort_weight == 7
  end

  test "rejects nonpositive and noninteger project weights" do
    for weight <- [0, -1, 1.5, "invalid"] do
      assert {:error, {:invalid_workflow_config, message}} = Schema.parse(%{"build_queue" => %{"project_effort_weight" => weight}})
      assert message =~ "build_queue.project_effort_weight"
    end
  end
end
