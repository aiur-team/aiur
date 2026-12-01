defmodule Aiur.Retention.PrewarmTest do
  use ExUnit.Case, async: true

  alias Aiur.Retention.Prewarm

  test "reports only stale repository prewarm bases while prewarming is disabled" do
    root = Path.join(System.tmp_dir!(), "aiur-retention-prewarm-#{System.unique_integer([:positive])}")
    latest = Path.join([root, "owner", "repo", "latest"])
    File.mkdir_p!(latest)
    File.write!(Path.join(latest, "build.bin"), String.duplicate("x", 13))
    now = DateTime.add(DateTime.utc_now(), 100 * 86_400, :second)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    assert [%{path: ^latest, rule: :prewarm_base, bytes: 13}] =
             Prewarm.candidates(30, now, prewarm_root: root, prewarm_enabled?: false)

    assert Prewarm.candidates(30, now, prewarm_root: root, prewarm_enabled?: true) == []
  end
end
