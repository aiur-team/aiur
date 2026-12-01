defmodule Aiur.RetentionTest do
  use ExUnit.Case, async: true

  alias Aiur.Config.Schema

  test "apply is a report-only no-op unless enabled and configured for apply" do
    workspace_root = Path.join(System.tmp_dir!(), "aiur-retention-apply-#{System.unique_integer([:positive])}")
    File.mkdir_p!(workspace_root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace_root) end)

    assert {:ok, settings} = Schema.parse(%{tracker: %{kind: "memory"}, workspace: %{root: workspace_root}})
    assert {:ok, report} = Aiur.Retention.apply(settings: settings)
    assert report.reclaimable_bytes == 0
    assert report.candidates == []
  end
end
