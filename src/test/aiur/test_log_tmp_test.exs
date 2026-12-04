defmodule Aiur.TestLogTmpTest do
  use ExUnit.Case, async: true

  setup do
    base = Aiur.TestSupport.tmp_root!("test-log-sweep")
    File.mkdir_p!(base)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(base) end)
    %{base: base, owner: File.stat!(base).uid}
  end

  test "allocates distinct test roots for evaluations in the same millisecond", %{base: base} do
    first = Aiur.TestLogTmp.test_root(base, 1_000, 123)
    second = Aiur.TestLogTmp.test_root(base, 1_000, 123)

    assert first != second
  end

  test "sweeps dead log roots while preserving live roots, symlinks and unrelated files", %{base: base} do
    {output, 0} = System.cmd("sh", ["-c", "echo $$"])
    pid = String.trim(output)
    dead = Aiur.TestLogTmp.test_root(base, 1, pid)
    dead_unique = Aiur.TestLogTmp.test_root(base, 1, pid)
    live = Aiur.TestLogTmp.test_root(base, 1, System.pid())
    other = Path.join(base, "other")
    link = Aiur.TestLogTmp.test_root(base, 2, pid)
    file = Aiur.TestLogTmp.test_root(base, 3, pid)
    for path <- [dead, dead_unique, live, other], do: File.mkdir!(path)
    File.write!(Path.join(dead, "fixture"), "remove")
    File.write!(Path.join(dead_unique, "fixture"), "remove")
    File.write!(Path.join(live, "fixture"), "keep")
    File.ln_s!(other, link)
    File.write!(file, "keep")
    config = Path.expand("../../config/config.exs", __DIR__)
    {output, status} = System.cmd("elixir", ["--erl", "+S 2:2", "-e", "Config.Reader.read!(#{inspect(config)}, env: :test, target: :host)"], stderr_to_stdout: true, env: [{"TMPDIR", base}])
    assert status == 0, output
    refute File.exists?(dead)
    refute File.exists?(dead_unique)
    assert File.read!(Path.join(live, "fixture")) == "keep"
    assert File.dir?(other)
    assert File.read_link!(link) == other
    assert File.read!(file) == "keep"
  end

  # Future safety guard: this also passes with cleanup entirely disabled.
  test "keeps foreign owners and inconclusive process checks", %{base: base, owner: owner} do
    root = Aiur.TestLogTmp.test_root(base, 1, "99999999")
    File.mkdir!(root)
    Aiur.TestLogTmp.sweep!(base, owner + 1, fn _ -> false end)
    assert File.dir?(root)
    Aiur.TestLogTmp.sweep!(base, owner, fn _ -> true end)
    assert File.dir?(root)
  end

  test "preserves roots whose PID is outside the current namespace", %{base: base, owner: owner} do
    root = Aiur.TestLogTmp.test_root(base, 1, "12345")
    File.mkdir!(root)
    File.write!(Path.join(root, "test.yaml"), "live fixture")

    Aiur.TestLogTmp.sweep!(base, owner, fn _pid -> false end, fn _pid -> false end)

    assert File.read!(Path.join(root, "test.yaml")) == "live fixture"
  end

  test "keeps unknown namespace roots and safely recognizes legacy roots", %{base: base, owner: owner} do
    unknown = Aiur.TestLogTmp.test_root_with_namespace(base, 1, "12345", nil)
    legacy = Path.join(base, "aiur-test-logs-1-#{System.pid()}")
    File.mkdir!(unknown)
    File.mkdir!(legacy)

    Aiur.TestLogTmp.sweep!(base, owner)

    assert File.dir?(unknown)
    assert File.dir?(legacy)
  end
end
