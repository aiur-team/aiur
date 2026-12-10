defmodule Aiur.Config.Schema.Claude do
  @moduledoc false
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false
  embedded_schema do
    # @config-reference config-configuration-agent-04 agent.claude.command | string | `aiur-claude` | Command launching the backend; native questions require aiur-claude >= 1.3.0, and short MCP socket directory support requires >= 1.3.1. |
    field(:command, :string, default: "aiur-claude")
    # @config-reference config-configuration-agent-04 agent.claude.model | string or nil | nil | Optional Claude model override. |
    field(:model, :string)
    # @config-reference config-configuration-agent-04 agent.claude.permission_mode | string | `bypassPermissions` | Claude permission mode. |
    field(:permission_mode, :string, default: "bypassPermissions")
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs) do
    schema
    |> cast(attrs, [:command, :model, :permission_mode], empty_values: [])
    |> validate_length(:command, min: 1)
  end
end
