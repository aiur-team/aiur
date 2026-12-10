defmodule Aiur.AgentEnvironment.WorkerPriorityTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentEnvironment.WorkerPriority
  alias Aiur.AppServer.{Adapter, Transport}

  describe "wrap/3" do
    test "prefixes the launch with nice -n <adjustment>" do
      assert WorkerPriority.wrap("/bin/bash", ["-c", "true"], nice: 7, nice_executable: "/usr/bin/nice") ==
               {"/usr/bin/nice", ["-n", "7", "/bin/bash", "-c", "true"]}
    end

    test "leaves the launch unchanged at adjustment 0" do
      assert WorkerPriority.wrap("/bin/bash", ["-c", "true"], nice: 0, nice_executable: "/usr/bin/nice") == {"/bin/bash", ["-c", "true"]}
    end

    test "leaves the launch unchanged when nice is unavailable" do
      ExUnit.CaptureLog.capture_log(fn ->
        assert WorkerPriority.wrap("/bin/bash", ["-c", "true"], nice: 10, nice_executable: nil) == {"/bin/bash", ["-c", "true"]}
      end)
    end

    test "defaults to agent.nice" do
      assert Aiur.Config.settings!().agent.nice == 10
      assert {_nice, ["-n", "10", "/bin/bash", "-c", "true"]} = WorkerPriority.wrap("/bin/bash", ["-c", "true"])
    end
  end

  test "a wrapped launch runs below the daemon's priority and keeps its own pid" do
    {program, args} = WorkerPriority.wrap(System.find_executable("bash"), ["-c", "echo $$ $(ps -o nice= -p $$)"], nice: 5)
    {output, 0} = System.cmd(program, args)
    [_pid, nice] = String.split(output)
    assert String.to_integer(nice) == min(beam_nice() + 5, 19)
  end

  for relay <- [true, false] do
    test "Adapter.start_port (relay: #{relay}) runs the agent at agent.nice and keeps its os_pid" do
      command = "echo \"agent $$ $(ps -o nice= -p $$)\"; sleep 5"
      assert {:ok, port} = Adapter.start_port(File.cwd!(), command, fn _port -> :ok end, relay: unquote(relay))
      assert_receive {^port, {:data, {:eol, "agent " <> rest}}}, 5_000
      [pid, nice] = String.split(rest)
      assert String.to_integer(nice) == min(beam_nice() + Aiur.Config.settings!().agent.nice, 19)
      assert {:os_pid, os_pid} = Transport.os_pid(port)
      assert Integer.to_string(os_pid) == pid
      Transport.close(port)
    end
  end

  defp beam_nice do
    {output, 0} = System.cmd("ps", ["-o", "nice=", "-p", System.pid()])
    output |> String.trim() |> String.to_integer()
  end
end
