defmodule Aiur.AgentRunner.NoopFloorDescendantsTest do
  # #8746: the default probe must ignore the agent launch chain.
  use ExUnit.Case, async: true

  alias Aiur.AgentRunner.NoopFloor

  defp spawn_tree(script) do
    port =
      Port.open({:spawn_executable, System.find_executable("bash")}, [:binary, :exit_status, args: ["-c", script]])

    {:os_pid, pid} = Port.info(port, :os_pid)
    on_exit(fn -> System.cmd("kill", ["-9", "-#{pid}"], stderr_to_stdout: true) end)
    wait_for_child(pid, 300)
    pid
  end

  # Block until the wrapper has forked, polling /proc (no fixed sleep).
  defp wait_for_child(pid, attempts) do
    children = File.read("/proc/#{pid}/task/#{pid}/children")

    cond do
      match?({:ok, kids} when kids != "", children) ->
        :ok

      attempts == 0 ->
        flunk("wrapper never forked a child")

      true ->
        receive do
        after
          10 -> wait_for_child(pid, attempts - 1)
        end
    end
  end

  # The grandchild forks after the wrapper's child, so poll instead of sleeping.
  defp wait_until(fun, attempts) do
    cond do
      fun.() ->
        true

      attempts == 0 ->
        false

      true ->
        receive do
        after
          10 -> wait_until(fun, attempts - 1)
        end
    end
  end

  test "a same-session child (provider, MCP server) does not count" do
    leader = spawn_tree("true; sh -c 'sleep 30; true'; true")
    # Give the grandchild time to appear, then confirm it never counts.
    assert wait_until(fn -> File.read!("/proc/#{leader}/task/#{leader}/children") != "" end, 300)
    refute NoopFloor.descendant_jobs?(leader)
  end

  test "a setsid child counts" do
    leader = spawn_tree("true; setsid sleep 30; true")
    assert wait_until(fn -> NoopFloor.descendant_jobs?(leader) end, 300)
  end

  test "a relay-shaped session yields its provider pid as the leader" do
    leader = spawn_tree("true; setsid sleep 30; true")
    session = %{port: self(), metadata: %{provider_pid: to_string(leader)}}
    assert pid = NoopFloor.leader_pid_for_test(session)
    assert pid == leader
    assert NoopFloor.leader_pid_for_test(%{port: self(), metadata: %{provider_pid: "abc"}}) == nil
    assert wait_until(fn -> NoopFloor.descendant_jobs?(pid) end, 300)
    assert NoopFloor.leader_pid_for_test(%{port: self(), metadata: %{}}) == nil
  end

  test "stalled?/3 with a relay-shaped session follows the sid filter" do
    progress = %{noop_since: 0}
    context = %{opts: [noop_floor_ms: 0, noop_now_ms: 1_000], workspace: "/nonexistent", worker_host: nil}

    same = spawn_tree("true; sh -c 'sleep 30; true'; true")
    assert wait_until(fn -> File.read!("/proc/#{same}/task/#{same}/children") != "" end, 300)
    assert NoopFloor.stalled?(progress, context, %{port: self(), metadata: %{provider_pid: to_string(same)}})

    detached = spawn_tree("true; setsid sleep 30; true")

    assert wait_until(
             fn -> not NoopFloor.stalled?(progress, context, %{port: self(), metadata: %{provider_pid: detached}}) end,
             300
           )
  end

  test "no leader means no background work" do
    refute NoopFloor.descendant_jobs?(nil)
  end
end
