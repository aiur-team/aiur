defmodule Aiur.Retention.CatalogTest do
  use ExUnit.Case, async: true

  alias Aiur.Retention.Catalog

  test "uses the shared workspace trash report as its workspace candidate source" do
    candidate = %{path: "/tmp/aiur-trash/workspace", rule: "workspace_trash", bytes: 19}
    parent = self()

    assert {:ok, report} =
             Catalog.report(
               report_fun: fn ->
                 send(parent, :shared_trash_report_requested)
                 {:ok, %{"reclaimable_bytes" => 19, "rules" => %{"workspace_trash" => 19}, "candidates" => [candidate]}}
               end
             )

    assert_received :shared_trash_report_requested
    assert report.reclaimable_bytes == 19
    assert report.rules == %{"workspace_trash" => 19}
    assert report.candidates == [candidate]
  end
end
