defmodule Aiur.Config.RetentionSchemaTest do
  use ExUnit.Case, async: true

  alias Aiur.Config.Schema

  test "retention is disabled and dry-run by default" do
    assert {:ok, settings} = Schema.parse(%{tracker: %{kind: "memory"}})
    assert settings.retention.enabled == false
    assert settings.retention.mode == "dry_run"
    assert settings.retention.interval_hours == 24
    assert settings.retention.newest_workspaces_per_repo == 5
  end

  test "retention accepts configured thresholds and extension hook" do
    assert {:ok, settings} =
             Schema.parse(%{
               tracker: %{kind: "memory"},
               retention: %{
                 enabled: true,
                 mode: "apply",
                 closed_workspace_days: 45,
                 trash_days: 21,
                 hook: "./.aiur/retention"
               }
             })

    assert settings.retention.enabled
    assert settings.retention.mode == "apply"
    assert settings.retention.closed_workspace_days == 45
    assert settings.retention.trash_days == 21
    assert settings.retention.hook == "./.aiur/retention"
  end

  test "retention rejects invalid mode and unsafe thresholds" do
    assert {:error, {:invalid_workflow_config, message}} =
             Schema.parse(%{
               tracker: %{kind: "memory"},
               retention: %{mode: "delete", trash_days: 0, low_disk_percent: 101}
             })

    assert message =~ "retention.mode is invalid"
    assert message =~ "retention.trash_days must be greater than 0"
  end
end
