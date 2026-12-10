defmodule Aiur.Config.Schema.Gates do
  @moduledoc false

  use Ecto.Schema
  import Ecto.Changeset

  defmodule Handoff do
    @moduledoc false

    use Ecto.Schema
    import Ecto.Changeset

    @primary_key false
    embedded_schema do
      # @config-reference config-gates-00 gates.handoff.required_evidence
      # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
      # @config-detail gates.handoff.required_evidence | object | `{}` | Maps a ticket label to evidence items a ticket carrying it must show before human-review. `name` is a JSON report at `.aiur/evidence/<name>.json` in the workspace with `pass: true`; `check:<name>` is a PR check run that concluded `success` at the PR head. Only an `evidence-waived:<item>` label (applied by an operator) waives an item. |
      field(:required_evidence, :map, default: %{})
    end

    @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
    def changeset(schema, attrs) do
      schema
      |> cast(attrs, [:required_evidence], empty_values: [])
      |> validate_change(:required_evidence, &validate_items/2)
    end

    defp validate_items(:required_evidence, map) do
      if Enum.all?(map, fn {label, items} -> is_binary(label) and valid_items?(items) end),
        do: [],
        else: [required_evidence: "must map each label to a non-empty list of item names"]
    end

    defp valid_items?(items), do: is_list(items) and items != [] and Enum.all?(items, &(is_binary(&1) and String.trim(&1) != ""))
  end

  @primary_key false
  embedded_schema do
    embeds_one(:handoff, Handoff, on_replace: :update, defaults_to_struct: true)
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs), do: schema |> cast(attrs, []) |> cast_embed(:handoff, with: &Handoff.changeset/2)
end
