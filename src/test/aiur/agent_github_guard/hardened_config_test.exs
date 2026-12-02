defmodule Aiur.AgentGitHubGuard.HardenedConfigTest do
  use Aiur.AgentGitHubGuardCase, async: true

  test "git wrapper permits only hardened config overrides on destructive workspace commands", context do
    init_git_workspace(context)

    hardened = [
      "-c",
      "core.fsmonitor=",
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "protocol.file.allow=never"
    ]

    assert {_output, 0} = run_git_guard(context, ["-C", context.workspace] ++ hardened ++ ["checkout", "--", "."])

    assert {output, 64} =
             run_git_guard(context, ["-C", context.workspace, "-c", "core.sshCommand=touch /tmp/pwned", "checkout", "--", "."])

    assert output =~ "destructive git commands cannot use competing repository context"
  end
end
