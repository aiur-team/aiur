defmodule Aiur.AgentSandbox.GitTest do
  use ExUnit.Case, async: true
  alias Aiur.AgentSandbox.Git

  test "shell helper applies the hardened config to subsequent git commands" do
    script =
      Git.shell_function() <>
        "\ngit config --get protocol.file.allow; git config --get core.hooksPath"

    assert {"never\n/dev/null\n", 0} = System.cmd("sh", ["-c", script], stderr_to_stdout: true)
  end
end
