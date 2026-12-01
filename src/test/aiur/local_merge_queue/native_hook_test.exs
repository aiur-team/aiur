defmodule Aiur.LocalMergeQueue.NativeHookTest do
  use ExUnit.Case, async: true

  import Aiur.TestSupport.RestackFixture, only: [git: 2]

  test "local gate and publish commands inherit a hard and soft address-space cap" do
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

    for mode <- ["check", "publish"] do
      assert System.cmd(executable, [mode, job, runner, command, log], stderr_to_stdout: true) == {"", 0},
             "expected the #{mode} launcher child to inherit both limits"
    end
  end
end
