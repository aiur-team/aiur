defmodule Aiur.LocalMergeQueue.NativeHookTest do
  use ExUnit.Case, async: true

  import Aiur.TestSupport.RestackFixture, only: [git: 2]

  @warning "warning: local merge queue aggregate memory cap unavailable; using a per-process address-space limit"

  test "the native gate and publish scope command sets an aggregate memory cap and preserves arguments" do
    root = Aiur.TestSupport.tmp_root!("local-queue-scope-command")
    File.mkdir_p!(root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    source = Path.expand("../../../native/local_merge_queue.rs", __DIR__)
    tests = Path.join(root, "local-merge-queue-tests")
    rustc = System.get_env("RUSTC") || System.find_executable("rustc")

    assert {_, 0} = System.cmd(rustc, ["--edition=2021", "--test", source, "-o", tests], stderr_to_stdout: true)
    assert {result, 0} = System.cmd(tests, ["--exact", "tests::scope_caps_each_hook_and_preserves_literal_command"], stderr_to_stdout: true)
    assert result =~ "1 passed"
  end

  test "the fallback warns and gives local gate and publish children a hard and soft address-space cap" do
    job = Aiur.TestSupport.tmp_root!("local-queue-hook-limit")
    File.mkdir_p!(job)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(job) end)
    source = Path.join(job, "candidate.git")
    runner = Path.join(job, "runner")
    log = Path.join(job, "hook.log")
    git(job, ["init", source])
    File.write!(Path.join(source, "candidate"), "tested")
    git(source, ["add", "candidate"])
    git(source, ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-m", "candidate"])
    git(source, ["update-ref", "refs/queue/candidate", "HEAD"])
    File.write!(runner, "#!/bin/sh\nexec /bin/sh -c \"$3\"\n")
    File.chmod!(runner, 0o700)

    executable = Application.app_dir(:aiur, "priv/local-merge-queue")
    command = "test -f candidate && awk '/^Max address space/ {capped = ($4 == 8589934592 && $5 == 8589934592)} END {exit !capped}' /proc/self/limits"

    missing_socket = Path.join(job, "no-user-manager")
    env = [{"XDG_RUNTIME_DIR", missing_socket}, {"DBUS_SESSION_BUS_ADDRESS", "unix:path=#{missing_socket}"}]

    for mode <- ["check", "publish"] do
      assert System.cmd(executable, [mode, job, runner, command, log], env: env, stderr_to_stdout: true) == {@warning <> "\n", 0},
             "expected the #{mode} launcher child to inherit both limits"

      assert File.read!(log) =~ @warning
    end
  end
end
