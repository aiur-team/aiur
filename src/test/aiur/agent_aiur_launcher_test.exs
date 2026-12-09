defmodule Aiur.AgentAiurLauncherTest do
  use ExUnit.Case, async: true

  alias Aiur.AgentAiurLauncher

  setup do
    dir = Path.join(System.tmp_dir!(), "aiur-launcher-#{System.unique_integer([:positive])}")
    File.mkdir_p!(Path.join(dir, "root/scripts"))
    File.mkdir_p!(Path.join(dir, "ws"))
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)
    %{dir: dir}
  end

  test "writes an aiur wrapper that execs the running checkout's launcher", %{dir: dir} do
    launcher = Path.join(dir, "root/scripts/aiurdev")
    File.write!(launcher, "#!/bin/sh\n")
    File.chmod!(launcher, 0o755)
    workspace = Path.join(dir, "ws")

    assert :ok = AgentAiurLauncher.install(workspace, repo_root: Path.join(dir, "root"))
    wrapper = Path.join(workspace, ".aiur-runtime/bin/aiur")
    assert File.read!(wrapper) =~ "exec '#{launcher}' \"$@\""
    assert Bitwise.band(File.stat!(wrapper).mode, 0o111) != 0
  end

  test "without a launcher it alerts on a version mismatch only", %{dir: dir} do
    workspace = Path.join(dir, "ws")
    parent = self()
    opts = fn out -> [repo_root: Path.join(dir, "none"), daemon_version: "0.0.9", version_runner: fn _ -> {:ok, out} end, alert: &send(parent, {:alert, &1})] end

    assert :ok = AgentAiurLauncher.install(workspace, opts.("aiur 0.0.8 (x y), cli 0.0.8"))
    assert_receive {:alert, message}, 1_000
    assert message =~ "0.0.9"

    assert :ok = AgentAiurLauncher.install(workspace, opts.("aiur 0.0.9 (x y)"))
    refute_receive {:alert, _}, 50
    refute File.exists?(Path.join(workspace, ".aiur-runtime/bin/aiur"))
  end
end
