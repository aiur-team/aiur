defmodule Aiur.Config.Schema.Retention do
  @moduledoc false
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false
  embedded_schema do
    # @config-reference config-configuration-25 retention.enabled
    # @config-detail retention.enabled | boolean | false | Enables scheduled retention maintenance. |
    field(:enabled, :boolean, default: false)
    # @config-reference config-configuration-25 retention.mode
    # @config-detail retention.mode | string | dry_run | `dry_run` reports candidates; `apply` moves eligible data to quarantine. |
    field(:mode, :string, default: "dry_run")
    # @config-reference config-configuration-25 retention.interval_hours
    # @config-detail retention.interval_hours | integer | 24 | Hours between maintenance passes; `0` disables the schedule. |
    field(:interval_hours, :integer, default: 24)
    # @config-reference config-configuration-25 retention.closed_workspace_days
    # @config-detail retention.closed_workspace_days | integer | 30 | Minimum age after ticket closure before a workspace is eligible. |
    field(:closed_workspace_days, :integer, default: 30)
    # @config-reference config-configuration-25 retention.trash_days
    # @config-detail retention.trash_days | integer | 14 | Quarantine hold before permanent removal. |
    field(:trash_days, :integer, default: 14)
    # @config-reference config-configuration-25 retention.log_days
    # @config-detail retention.log_days | integer | 90 | Maximum age of inactive session directories under `~/.aiur/logs`; `0` disables log cleanup. |
    field(:log_days, :integer, default: 90)
    # @config-reference config-configuration-25 retention.prewarm_days
    # @config-detail retention.prewarm_days | integer | 14 | Maximum age of the warm-base checkout when `prewarm.enabled` is false; `0` disables cleanup. |
    field(:prewarm_days, :integer, default: 14)
    # @config-reference config-configuration-25 retention.newest_workspaces_per_repo
    # @config-detail retention.newest_workspaces_per_repo | integer | 5 | Newest workspaces per repository that are always protected. |
    field(:newest_workspaces_per_repo, :integer, default: 5)
    # @config-reference config-configuration-25 retention.low_disk_percent
    # @config-detail retention.low_disk_percent | integer | 0 | Also run maintenance at or above this disk-use percentage; `0` disables the trigger. |
    field(:low_disk_percent, :integer, default: 0)
    # @config-reference config-configuration-25 retention.quarantine_dir
    # @config-detail retention.quarantine_dir | string path | ~/.aiur/trash | Quarantine directory for recoverable removals. |
    field(:quarantine_dir, :string, default: "~/.aiur/trash")
    # @config-reference config-configuration-25 retention.hook
    # @config-detail retention.hook | string | nil | Optional project executable called with `report` or `apply` and a JSON policy document. |
    field(:hook, :string)
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs) do
    schema
    |> cast(attrs, [:enabled, :mode, :interval_hours, :closed_workspace_days, :trash_days, :log_days, :prewarm_days, :newest_workspaces_per_repo, :low_disk_percent, :quarantine_dir, :hook],
      empty_values: []
    )
    |> validate_inclusion(:mode, ["dry_run", "apply"])
    |> validate_number(:interval_hours, greater_than_or_equal_to: 0)
    |> validate_number(:closed_workspace_days, greater_than_or_equal_to: 0)
    |> validate_number(:trash_days, greater_than: 0)
    |> validate_number(:log_days, greater_than_or_equal_to: 0)
    |> validate_number(:prewarm_days, greater_than_or_equal_to: 0)
    |> validate_number(:newest_workspaces_per_repo, greater_than_or_equal_to: 0)
    |> validate_number(:low_disk_percent, greater_than_or_equal_to: 0, less_than_or_equal_to: 100)
    |> validate_length(:quarantine_dir, min: 1)
    |> validate_length(:hook, min: 1)
  end
end
