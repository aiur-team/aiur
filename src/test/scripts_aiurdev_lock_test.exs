defmodule ScriptsAiurdevLockTest do
  use ExUnit.Case, async: false

  import Aiur.TestSupport.AiurdevCase

  test "an old ownerless rebuild lock is reclaimed within a bounded time" do
    root = fake_repo()
    mise = fake_mise()
    lock = Path.join([root, "src", "_build", ".aiurdev-build.lock"])

    seed_ready_release(root)
    File.mkdir_p!(lock)
    File.touch!(lock, {{2000, 1, 1}, {0, 0, 0}})

    {pid_file, wrapper} = spawn_shim_with_pid(root, ["--bg"])
    task = run_shim_task(wrapper, root, mise)

    case Task.yield(task, 10_000) do
      {:ok, {out, 0}} ->
        assert out =~ "ENGINE_ARGS: --bg"

      _ ->
        terminate_shim(pid_file)
        Task.shutdown(task, :brutal_kill)
        flunk("an old ownerless rebuild lock blocked the launch")
    end

    refute File.exists?(lock)
  end

  test "SIGINT/SIGTERM cancels a waiter without removing the held lock" do
    for {signal, expected_status} <- [{"INT", 130}, {"TERM", 143}] do
      root = fake_repo()
      mise = fake_mise()
      lock = Path.join([root, "src", "_build", ".aiurdev-build.lock"])
      File.mkdir_p!(lock)
      File.write!(Path.join(lock, "owner"), "#{System.pid()} held by test\n")

      {pid_file, wrapper} = spawn_shim_with_pid(root, ["--bg"])
      task = run_shim_task(wrapper, root, mise)
      wait_until(fn -> File.exists?(pid_file) end, 10_000)
      pid = pid_file |> File.read!() |> String.trim()
      wait_until(fn -> match?({_, 0}, System.cmd("pgrep", ["-P", pid, "sleep"])) end, 5_000)
      System.cmd("kill", ["-#{signal}", pid])

      case Task.yield(task, 5_000) do
        {:ok, {out, ^expected_status}} ->
          assert out =~ "waiting for aiurdev rebuild lock"

        _ ->
          System.cmd("kill", ["-KILL", pid])
          Task.shutdown(task, :brutal_kill)
          flunk("SIG#{signal} did not cancel the rebuild-lock waiter")
      end

      assert File.read!(Path.join(lock, "owner")) =~ "#{System.pid()} held by test"
      assert Path.wildcard(lock <> ".owner.*", match_dot: true) == []
    end
  end

  defp run_shim_task(wrapper, root, mise) do
    Task.async(fn ->
      System.cmd("bash", [wrapper],
        env: [
          {"AIUR_REPO_ROOT", root},
          {"AIUR_MISE_BIN", mise},
          {"AIUR_AGENT_WORKSPACE", nil},
          {"TMUX", nil}
        ],
        stderr_to_stdout: true
      )
    end)
  end

  defp terminate_shim(pid_file) do
    pid = pid_file |> File.read!() |> String.trim()
    System.cmd("kill", ["-KILL", pid])
  end
end
