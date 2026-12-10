defmodule AiurEnginePrePrToolchainTest do
  use ExUnit.Case, async: false
  import Aiur.PrePrFixture

  @engine Path.expand("../../packaging/npm/aiur-cli/libexec/aiur-engine.sh", __DIR__)

  test "structural gate gives its subprocesses the pinned toolchain" do
    fixture = fixture("structure-toolchain")
    repo = Path.join(fixture, "repo")

    File.write!(Path.join(repo, "scripts/check-pr-structure.py"), """
    import subprocess
    assert subprocess.check_output(["pinned-tool"], text=True).strip() == "pinned version"
    """)

    git!(repo, ["commit", "-am", "add structural tool probe"])
    {output, status} = run_with_installed_tools(fixture, repo)

    assert status == 0, output
    assert output =~ "PASS check-pr-structure"
  end

  test "isolated reader HOME reuses the installed toolchain" do
    fixture = fixture("reader-toolchain")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])
    File.mkdir_p!(Path.join(repo, "src/test"))
    File.write!(Path.join(repo, "src/test/reader_test.exs"), "File.read!(\"collision.txt\")\n")
    File.write!(Path.join(repo, "collision.txt"), "feature\n")
    git!(repo, ["add", "."])
    git!(repo, ["commit", "-m", "add reader fixture"])

    {output, status} = run_with_installed_tools(fixture, repo)

    refute File.exists?(Path.join(fixture, "install-attempt")), output
    assert status == 0, output
    assert output =~ "PASS reader tests"
    assert File.read!(Path.join(fixture, "reader-home")) =~ Path.join(fixture, "aiur-pre-pr.")
  end

  defp run_with_installed_tools(fixture, repo) do
    home = Path.join(fixture, "home")
    tool = Path.join(home, ".local/share/mise/installs/pinned-tool/1/bin/pinned-tool")
    File.mkdir_p!(Path.dirname(tool))
    File.write!(tool, "#!/bin/sh\necho 'pinned version'\n")
    File.chmod!(tool, 0o755)
    mise = Path.join(fixture, "bin/mise")
    File.rename!(mise, mise <> "-fixture")

    File.write!(mise, """
    #!/usr/bin/env bash
    data_dir="${MISE_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/mise}"
    tool_bin="$data_dir/installs/pinned-tool/1/bin"
    if [[ "$*" == *"mix test"* ]]; then
      echo "$HOME" > "#{fixture}/reader-home"
      test -x "$tool_bin/pinned-tool" || { touch "#{fixture}/install-attempt"; exit 1; }
    fi
    if [[ "$*" == *check-pr-structure.py* ]]; then
      shift 2
      PATH="$tool_bin:$PATH" exec "$@"
    fi
    exec "$0-fixture" "$@"
    """)

    File.chmod!(mise, 0o755)

    System.cmd("bash", [@engine, "pre-pr"],
      cd: repo,
      env: [
        {"HOME", home},
        {"MISE_DATA_DIR", nil},
        {"XDG_DATA_HOME", nil},
        {"TMPDIR", fixture},
        {"BASH_ENV", nil},
        {"PRE_PR_GATE_MODE", "pass"},
        {"PATH", Path.join(fixture, "bin") <> ":" <> System.get_env("PATH")}
      ],
      stderr_to_stdout: true
    )
  end
end
