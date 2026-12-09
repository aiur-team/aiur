defmodule Aiur.Retention.HookTest do
  use ExUnit.Case, async: true

  alias Aiur.Retention.Hook

  test "sends the JSON policy to the project hook and decodes its extension report" do
    root = Path.join(System.tmp_dir!(), "aiur-retention-hook-#{System.unique_integer([:positive])}")
    script = Path.join(root, "hook")
    File.mkdir_p!(root)
    File.write!(script, "#!/bin/sh\n[ -z \"$OPENAI_API_KEY\" ] || exit 9\ncat >/dev/null\nprintf '{\"reclaimable_bytes\":23}'\n")
    File.chmod!(script, 0o700)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    assert {:ok, %{"reclaimable_bytes" => 23}} = Hook.run(script, :report, %{log_days: 4})
  end

  test "rejects non executable paths" do
    path = Path.join(System.tmp_dir!(), "aiur-retention-hook-#{System.unique_integer([:positive])}")
    File.write!(path, "not executable")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(path) end)

    assert {:error, :hook_not_executable} = Hook.run(path, :report, %{})
  end
end
