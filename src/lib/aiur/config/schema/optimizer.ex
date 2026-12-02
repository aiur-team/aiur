defmodule Aiur.Config.Schema.Optimizer do
  @moduledoc false

  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false
  embedded_schema do
    # @config-reference config-optimizer optimizer.enabled
    # @config-detail optimizer.enabled | boolean | false | Starts a read-only optimization analysis on the configured cadence. |
    field(:enabled, :boolean, default: false)
    # @config-reference config-optimizer optimizer.cadence
    # @config-detail optimizer.cadence | string | `weekly` | Analysis cadence in UTC: hourly, daily, or weekly. |
    field(:cadence, :string, default: "weekly")
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs) do
    schema
    |> cast(attrs, [:enabled, :cadence], empty_values: [])
    |> validate_required([:enabled, :cadence])
    |> validate_inclusion(:cadence, ~w(hourly daily weekly))
  end
end
