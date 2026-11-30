defmodule Aiur.Config.Schema.AgentTrigger do
  @moduledoc false
  use Ecto.Schema

  import Ecto.Changeset

  alias Aiur.Config.BundledWorkerSkills

  @primary_key false
  embedded_schema do
    # @config-reference config-configuration-00 agent_triggers.name
    # @config-detail agent_triggers.name | string | required | Stable, unique lowercase trigger name. |
    field(:name, :string)
    # @config-reference config-configuration-00 agent_triggers.schedule
    # @config-detail agent_triggers.schedule | string | nil | UTC cadence: hourly, daily, or weekly. Set exactly one of schedule or event. |
    field(:schedule, :string)
    # @config-reference config-configuration-00 agent_triggers.event
    # @config-detail agent_triggers.event | string | nil | Exact live Aiur event topic. Set exactly one of schedule or event. |
    field(:event, :string)
    # @config-reference config-configuration-00 agent_triggers.skill
    # @config-detail agent_triggers.skill | string | required | Bundled skill to preload in the worker. |
    field(:skill, :string)
    # @config-reference config-configuration-00 agent_triggers.prompt
    # @config-detail agent_triggers.prompt | string | required | Worker request, up to 20,000 bytes. |
    field(:prompt, :string)
    # @config-reference config-configuration-00 agent_triggers.complexity
    # @config-detail agent_triggers.complexity | integer | required | Worker routing complexity, from 1 to 5. |
    field(:complexity, :integer)
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs) do
    schema
    |> cast(attrs, [:name, :schedule, :event, :skill, :prompt, :complexity])
    |> validate_required([:name, :skill, :prompt, :complexity])
    |> validate_format(:name, ~r/\A[a-z0-9][a-z0-9_-]{0,63}\z/)
    |> validate_format(:event, ~r/\A[A-Za-z0-9_:-]+(?:\.[A-Za-z0-9_:-]+)+\z/)
    |> validate_length(:event, max: 200)
    |> validate_inclusion(:schedule, ~w(hourly daily weekly))
    |> validate_inclusion(:skill, BundledWorkerSkills.names())
    |> validate_length(:prompt, max: 20_000, count: :bytes)
    |> validate_number(:complexity, greater_than_or_equal_to: 1, less_than_or_equal_to: 5)
    |> validate_source()
    |> validate_complexity(attrs["complexity"])
  end

  defp validate_complexity(changeset, value) when is_integer(value) or is_nil(value), do: changeset
  defp validate_complexity(changeset, _value), do: add_error(changeset, :complexity, "must be an integer")

  defp validate_source(changeset) do
    case {get_field(changeset, :schedule), get_field(changeset, :event)} do
      {nil, event} when is_binary(event) -> changeset
      {schedule, nil} when is_binary(schedule) -> changeset
      _ -> add_error(changeset, :schedule, "set exactly one of schedule or event")
    end
  end
end
