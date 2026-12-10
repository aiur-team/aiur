defmodule Aiur.AgentControlCLIStatusJsonTest do
  use ExUnit.Case, async: true

  import ExUnit.CaptureIO

  test "status --json ends with a zero exit marker after the JSON object" do
    output = capture_io(fn -> Aiur.AgentControlCLI.status(json: true) end)
    lines = String.split(output, "\n", trim: true)

    assert List.last(lines) == "__AIUR_CONTROL_EXIT__:0"
    assert %{"projects" => projects} = lines |> Enum.find(&String.starts_with?(&1, "{")) |> Jason.decode!()
    assert is_list(projects)
  end
end
