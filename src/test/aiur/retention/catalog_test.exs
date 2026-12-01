defmodule Aiur.Retention.CatalogTest do
  use ExUnit.Case, async: true

  alias Aiur.Retention.Catalog

  test "catalog uses the shared workspace-trash report and never walks .aiur-trash directly" do
    root = Path.join(System.tmp_dir!(), "aiur-retention-catalog-#{System.unique_integer([:positive])}")
    trash = Path.join(root, ".aiur-trash")
    File.mkdir_p!(trash)
    File.write!(Path.join(trash, "data"), "retained")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    report = %{reclaimable_bytes: 23, rules: %{workspace_trash: 23}, candidates: [%{path: "expired", bytes: 23}]}
    assert {:ok, ^report} = Catalog.report(report_fun: fn -> {:ok, report} end)
    assert File.exists?(Path.join(trash, "data"))
  end
end
