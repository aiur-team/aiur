defmodule Aiur.Config.Schema.Workspace do
  @moduledoc false
  use Ecto.Schema
  import Ecto.Changeset

  # Bounds of the uncommitted-work save that runs before Aiur deletes or
  # recreates a dirty workspace (#2743). See `Aiur.Workspace.WipPreservation`.
  @wip_fields [
    :wip_max_bytes,
    :wip_max_file_bytes,
    :wip_max_dir_files,
    :wip_command_timeout_ms,
    :wip_retention_bytes,
    :wip_retention_days
  ]

  @retention_fields [:retention_days, :retention_bytes, :output_warning_bytes]

  @primary_key false
  embedded_schema do
    # @config-reference config-configuration-05 workspace.root
    # @config-detail workspace.root | string path | tmp `aiur_workspaces` | Root for agent workspaces. |
    # Resolve the default in Schema.finalize_settings/1 so a runtime TMPDIR
    # change is not shadowed by the value captured when this module compiled.
    field(:root, :string)
    # @config-reference config-configuration-05 workspace.bootstrap_image
    # @config-detail workspace.bootstrap_image | string | nil | Docker image for warm build-cache seeding. |
    field(:bootstrap_image, :string)
    # @config-reference config-configuration-05 workspace.bootstrap_image_pull
    # @config-detail workspace.bootstrap_image_pull | boolean | false | Pulls the bootstrap image before seeding. |
    field(:bootstrap_image_pull, :boolean, default: false)
    # @config-reference config-configuration-05 workspace.retention_days
    # @config-detail workspace.retention_days | integer | 7 | Maximum age in days of a closed workspace in trash. |
    field(:retention_days, :integer, default: 7)
    # @config-reference config-configuration-05 workspace.retention_bytes
    # @config-detail workspace.retention_bytes | integer | 107374182400 | Allocated-byte cap per repository and host for workspace trash (100 GiB). |
    field(:retention_bytes, :integer, default: 107_374_182_400)
    # @config-reference config-configuration-05 workspace.output_warning_bytes
    # @config-detail workspace.output_warning_bytes | integer | 104857600 | Report large ignored or untracked outputs when their combined allocated size reaches this threshold (100 MiB). |
    field(:output_warning_bytes, :integer, default: 104_857_600)
    # @config-reference config-configuration-05 workspace.persistent_paths
    # @config-detail workspace.persistent_paths | map | `%{}` | Workspace-relative symlink paths mapped to existing absolute host directories. |
    field(:persistent_paths, :map, default: %{})
    # @config-reference config-configuration-05 workspace.wip_max_bytes
    # @config-detail workspace.wip_max_bytes | integer | 52428800 | Cap in bytes of one save of uncommitted work (50 MiB). Untracked files past it are skipped; the tracked patch is always kept. |
    field(:wip_max_bytes, :integer, default: 52_428_800)
    # @config-reference config-configuration-05 workspace.wip_max_file_bytes
    # @config-detail workspace.wip_max_file_bytes | integer | 10485760 | An untracked file larger than this (10 MiB) is skipped in a save. |
    field(:wip_max_file_bytes, :integer, default: 10_485_760)
    # @config-reference config-configuration-05 workspace.wip_max_dir_files
    # @config-detail workspace.wip_max_dir_files | integer | 10000 | An untracked directory with more files than this, or a nested repository, is skipped whole. |
    field(:wip_max_dir_files, :integer, default: 10_000)
    # @config-reference config-configuration-05 workspace.wip_command_timeout_ms
    # @config-detail workspace.wip_command_timeout_ms | integer | 60000 | Time limit of each `git` and `tar` command of a save. A timeout keeps the workspace, except for a closed ticket. |
    field(:wip_command_timeout_ms, :integer, default: 60_000)
    # @config-reference config-configuration-05 workspace.wip_retention_bytes
    # @config-detail workspace.wip_retention_bytes | integer | 2147483648 | Cap in bytes of all of `wip-preserved/` (2 GiB). Closed tickets' saves are pruned first. |
    field(:wip_retention_bytes, :integer, default: 2_147_483_648)
    # @config-reference config-configuration-05 workspace.wip_retention_days
    # @config-detail workspace.wip_retention_days | integer | 14 | Saves older than this are pruned. The newest save of an open ticket is never pruned. |
    field(:wip_retention_days, :integer, default: 14)
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs) do
    changeset =
      schema
      |> cast(attrs, [:root, :bootstrap_image, :bootstrap_image_pull, :persistent_paths] ++ @retention_fields ++ @wip_fields, empty_values: [])
      |> validate_length(:bootstrap_image, min: 1)
      |> validate_required([:persistent_paths | @retention_fields])
      |> validate_change(:persistent_paths, &validate_links/2)

    changeset = validate_number(changeset, :retention_days, less_than_or_equal_to: 36_500)
    changeset = validate_number(changeset, :output_warning_bytes, less_than_or_equal_to: 9_007_199_254_740_991)
    Enum.reduce(@wip_fields ++ @retention_fields, changeset, &validate_number(&2, &1, greater_than: 0))
  end

  defp validate_links(field, paths) do
    if Enum.all?(paths, &valid_link?/1) and no_overlapping_links?(Map.keys(paths)),
      do: [],
      else: [{field, "must map non-overlapping relative paths to absolute directories outside the checkout"}]
  end

  defp valid_link?({link, target}) when is_binary(link) and is_binary(target) do
    [first | _] = parts = String.split(link, "/")

    first not in [".aiur", ".aiur-runtime", ".aiur-trash", "logs"] and
      Enum.all?(parts, &(&1 not in ["", ".", "..", ".git"])) and
      String.starts_with?(target, "/") and
      not String.contains?(link <> target, <<0>>)
  end

  defp valid_link?(_), do: false

  defp no_overlapping_links?(links) do
    names = MapSet.new(links)

    Enum.all?(links, fn link ->
      parents = link |> Path.split() |> Enum.drop(-1) |> Enum.scan(&Path.join(&2, &1))
      Enum.all?(parents, &(not MapSet.member?(names, &1)))
    end)
  end
end
