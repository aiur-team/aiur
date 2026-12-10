defmodule LocalHost.NativeTest do
  use ExUnit.Case, async: true

  test "the path dependency builds and runs its native executable" do
    assert {:ok, "pong\n"} = VoiceConverse.Native.run(["ping"])
  end
end
