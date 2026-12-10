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

  test "a reclaimer that stalls past the stale age keeps its guard" do
    root = fake_repo()
    mise = fake_mise()
    lock = Path.join([root, "src", "_build", ".aiurdev-build.lock"])
    race = Path.join(root, "race")
    log = Path.join(root, "release.log")
    File.mkdir_p!(lock)
    File.mkdir_p!(race)
    File.write!(Path.join(lock, "owner"), "2147483646 dead owner\n")

    # An exported bash function shadows `mv` in both shims. The first waiter to
    # move the dead lock (the guard holder) stalls past the 5 s stale age, until
    # another process owns the lock or 8 s pass. If the other waiter clears the
    # live holder's guard by age and takes the lock, the stalled holder then
    # moves that live lock into its tombstone and both build at once.
    stalled_mv = ~S"""
    () { case "${1:-}" in *.aiurdev-build.lock)
      if mkdir "$RACE_DIR/stalled" 2>/dev/null; then
        n=0; while { [ ! -e "$1/owner" ] || grep -q '^2147483646 ' "$1/owner"; } && [ "$n" -lt 160 ]; do command sleep 0.05; n=$((n+1)); done
      fi ;;
    esac; command mv "$@"; }
    """

    env = [
      {"AIUR_REPO_ROOT", root},
      {"AIUR_MISE_BIN", mise},
      {"AIUR_FAKE_MISE_RELEASE_LOG", log},
      {"AIUR_FAKE_MISE_RELEASE_SLEEP", "1.0"},
      {"AIUR_AGENT_WORKSPACE", nil},
      {"TMUX", nil},
      {"RACE_DIR", race},
      {"BASH_FUNC_mv%%", stalled_mv}
    ]

    tasks =
      for _ <- 1..2 do
        Task.async(fn -> System.cmd("bash", [script(), "--bg"], env: env, stderr_to_stdout: true) end)
      end

    for {out, status} <- Task.await_many(tasks, 40_000), do: assert(status == 0, out)

    assert File.dir?(Path.join(race, "stalled")), "the guard holder never stalled"
    starts = log |> File.read!() |> String.split("\n", trim: true)
    assert length(starts) == 1, "both waiters built under the lock: #{inspect(starts)}"
    assert Path.wildcard(lock <> "*", match_dot: true) == []
  end

  test "two waiters reclaiming the same dead owner never both hold the lock" do
    root = fake_repo()
    mise = fake_mise()
    lock = Path.join([root, "src", "_build", ".aiurdev-build.lock"])
    race = Path.join(root, "race")
    log = Path.join(root, "release.log")
    dead_pid = "2147483646"
    File.mkdir_p!(lock)
    File.mkdir_p!(race)
    File.write!(Path.join(lock, "owner"), "#{dead_pid} dead owner\n")

    # An exported bash function shadows `kill` inside both shims. Each waiter
    # reports the dead owner, then waits for the other to see it too. The
    # second one is held until the first has reclaimed and re-taken the lock,
    # which is the interleaving that let it delete a live lock.
    staged_kill = ~S"""
    () { if [ "${1:-}" = -0 ] && [ "${2:-}" = "$RACE_DEAD_PID" ]; then
      if [ ! -e "$RACE_DIR/seen.$$" ]; then
        : > "$RACE_DIR/seen.$$"
        n=0; while [ "$(ls "$RACE_DIR" | grep -c '^seen')" -lt 2 ] && [ "$n" -lt 200 ]; do command sleep 0.05; n=$((n+1)); done
        if ! mkdir "$RACE_DIR/first" 2>/dev/null; then
          n=0; while { [ ! -e "$RACE_LOCK/owner" ] || grep -q "^$RACE_DEAD_PID " "$RACE_LOCK/owner"; } && [ "$n" -lt 200 ]; do command sleep 0.05; n=$((n+1)); done
        fi
      fi
      return 1
    fi; builtin kill "$@"; }
    """

    env = [
      {"AIUR_REPO_ROOT", root},
      {"AIUR_MISE_BIN", mise},
      {"AIUR_FAKE_MISE_RELEASE_LOG", log},
      {"AIUR_FAKE_MISE_RELEASE_SLEEP", "1.0"},
      {"AIUR_AGENT_WORKSPACE", nil},
      {"TMUX", nil},
      {"RACE_DIR", race},
      {"RACE_LOCK", lock},
      {"RACE_DEAD_PID", dead_pid},
      {"BASH_FUNC_kill%%", staged_kill}
    ]

    tasks =
      for _ <- 1..2 do
        Task.async(fn -> System.cmd("bash", [script(), "--bg"], env: env, stderr_to_stdout: true) end)
      end

    for {out, status} <- Task.await_many(tasks, 30_000), do: assert(status == 0, out)

    assert length(Path.wildcard(Path.join(race, "seen.*"))) == 2, "both waiters must see the dead owner"
    starts = log |> File.read!() |> String.split("\n", trim: true)
    assert length(starts) == 1, "both waiters built under the lock: #{inspect(starts)}"
    refute File.exists?(lock)
    assert Path.wildcard(lock <> ".*", match_dot: true) == []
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
