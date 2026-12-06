defmodule Aiur.AgentRunner.NoopFloorDescendantsTest do
  # #8746: the default probe must ignore the agent launch chain.
  use ExUnit.Case, async: true

  alias Aiur.AgentRunner.NoopFloor

  defp spawn_tree(script) do
    port =
      Port.open({:spawn_executable, System.find_executable("bash")}, [:binary, :exit_status, args: ["-c", script]])

    {:os_pid, pid} = Port.info(port, :os_pid)
    on_exit(fn -> System.cmd("kill", ["-9", "-#{pid}"], stderr_to_stdout: true) end)
    Process.sleep(300)
    pid
  end

  test "a bash -c wrapper around the provider does not count" do
    leader = spawn_tree("true; sleep 30; true")
    refute NoopFloor.descendant_jobs?(leader)
  end

  test "a job started by the provider counts" do
    leader = spawn_tree("true; sh -c 'sleep 30; true'; true")
    assert NoopFloor.descendant_jobs?(leader)
  end

  test "no leader means no background work" do
    refute NoopFloor.descendant_jobs?(nil)
  end
end
