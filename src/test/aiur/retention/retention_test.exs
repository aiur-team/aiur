defmodule Aiur.RetentionTest do
  use ExUnit.Case, async: true

  test "purge removes expired retention entries but preserves unrelated trash" do
    root = Path.join(System.tmp_dir!(), "aiur-retention-purge-#{System.unique_integer([:positive])}")
    owned = Path.join(root, "aiur-retention-item-old-workspace")
    unrelated = Path.join(root, "user-trash")
    File.mkdir_p!(owned)
    File.write!(Path.join(owned, "data"), "old")
    File.mkdir_p!(unrelated)
    File.write!(Path.join(unrelated, "data"), "keep")
    now = DateTime.add(DateTime.utc_now(), 100 * 86_400, :second)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    assert {:ok, [^owned]} = Aiur.Retention.purge_expired(root, 14, now)
    refute File.exists?(owned)
    assert File.exists?(unrelated)
  end
end
