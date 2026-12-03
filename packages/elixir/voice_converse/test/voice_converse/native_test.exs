defmodule VoiceConverse.NativeTest do
  use ExUnit.Case, async: true
  alias Mix.Tasks.Compile.VoiceConverseNative
  alias VoiceConverse.{Native, TestCleanup}

  setup do
    dir = Path.join(System.tmp_dir!(), "vc_native_#{System.unique_integer([:positive])}")
    File.mkdir_p!(dir)
    on_exit(fn -> TestCleanup.rm_rf!(dir) end)
    %{source: Path.join(dir, "main.rs"), target: Path.join(dir, "out/exe")}
  end

  test "the compiled package runs its executable from priv" do
    assert Native.executable() == Application.app_dir(:voice_converse, "priv/voice-converse-native")
    assert {:ok, "pong\n"} = Native.run(["ping"])
    assert {:error, {2, "usage: voice-converse-native ping\n"}} = Native.run(["nope"])
  end

  test "builds, skips an unchanged source and rebuilds after an edit", %{source: source, target: target} do
    File.write!(source, ~s|fn main() { println!("one"); }|)
    assert :ok = VoiceConverseNative.build(source, target)
    assert {"one\n", 0} = System.cmd(target, [])
    assert :noop = VoiceConverseNative.build(source, target)

    File.write!(source, ~s|fn main() { println!("two"); }|)
    assert :ok = VoiceConverseNative.build(source, target)
    assert {"two\n", 0} = System.cmd(target, [])
  end

  test "a failed build raises with rustc diagnostics and keeps the old executable", %{source: source, target: target} do
    File.write!(source, ~s|fn main() { println!("one"); }|)
    assert :ok = VoiceConverseNative.build(source, target)

    File.write!(source, "fn main() { let x: u8 = \"text\"; }")
    error = assert_raise Mix.Error, fn -> VoiceConverseNative.build(source, target) end
    assert error.message =~ "VoiceConverse native build failed for #{source}"
    assert error.message =~ "mismatched types"
    assert {"one\n", 0} = System.cmd(target, [])
    assert Path.wildcard(target <> ".*.tmp") == []
  end
end
