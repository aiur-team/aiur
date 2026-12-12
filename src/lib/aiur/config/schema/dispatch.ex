defmodule Aiur.Config.Schema.Dispatch.DesignGate do
  @moduledoc false
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false
  embedded_schema do
    # @config-reference config-configuration-00 dispatch.design_gate.command
    # @config-detail dispatch.design_gate.command | string | `nil` | Optional command checking approved design sources before dispatch. |
    field(:command, :string)
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs), do: cast(schema, attrs, [:command])
end

defmodule Aiur.Config.Schema.Dispatch do
  @moduledoc false
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false
  embedded_schema do
    embeds_one(:design_gate, Aiur.Config.Schema.Dispatch.DesignGate, on_replace: :update, defaults_to_struct: true)
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs), do: schema |> cast(attrs, []) |> cast_embed(:design_gate)

  @doc false
  @spec command(map()) :: String.t() | nil
  def command(settings) do
    settings |> Map.get(:dispatch, %{}) |> then(&Map.get(&1 || %{}, :design_gate, %{})) |> then(&Map.get(&1 || %{}, :command))
  end
end
