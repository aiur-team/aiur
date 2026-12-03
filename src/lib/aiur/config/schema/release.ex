defmodule Aiur.Config.Schema.Release do
  @moduledoc false
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false
  embedded_schema do
    # @config-reference config-configuration-release release.windows
    # @config-detail release.windows | list of UTC hours | [0, 12] | Up to two one-hour routine upgrade windows per day. An empty list disables routine upgrades. |
    field(:windows, {:array, :integer}, default: [0, 12])
    # @config-reference config-configuration-release release.proof_timeout_seconds
    # @config-detail release.proof_timeout_seconds | integer | 300 | Seconds to wait for live dispatch after startup (1–900). |
    field(:proof_timeout_seconds, :integer, default: 300)
    # @config-reference config-configuration-release release.busy_hook
    # @config-detail release.busy_hook | executable path | none | An absolute path evaluated before staging and before swap. Nonzero exit or timeout defers the upgrade. |
    field(:busy_hook, :string)
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs) do
    schema
    |> cast(attrs, [:windows, :proof_timeout_seconds, :busy_hook], empty_values: [])
    |> validate_required([:windows, :proof_timeout_seconds])
    |> validate_change(:windows, fn :windows, hours ->
      if length(hours) <= 2 and Enum.uniq(hours) == hours and Enum.all?(hours, &(&1 in 0..23)),
        do: [],
        else: [windows: "must contain up to two distinct UTC hours (0–23)"]
    end)
    |> validate_number(:proof_timeout_seconds, greater_than_or_equal_to: 1, less_than_or_equal_to: 900)
    |> validate_format(:busy_hook, ~r{^/}, message: "must be an absolute executable path")
  end
end
