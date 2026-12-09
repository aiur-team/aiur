defmodule Aiur.Config.Schema.ApprovedWork do
  @moduledoc false

  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false
  embedded_schema do
    # @config-reference config-configuration-agent-approved-work approved_work.enabled
    # @config-detail approved_work.enabled | boolean | `false` | Adds approved PR heads, approved designs and answered Commands to every worker's prompt. |
    field(:enabled, :boolean, default: false)
    # @config-reference config-configuration-agent-approved-work approved_work.trial_tickets
    # @config-detail approved_work.trial_tickets | list of strings | `[]` | Ticket numbers that get the same prompt section while `approved_work.enabled` is `false`. |
    field(:trial_tickets, {:array, :string}, default: [])
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs) do
    schema
    |> cast(attrs, [:enabled, :trial_tickets], empty_values: [])
    |> validate_required([:enabled])
  end
end
