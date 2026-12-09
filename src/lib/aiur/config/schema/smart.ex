defmodule Aiur.Config.Schema.Smart do
  @moduledoc "Settings for `agent.account_selection: smart` (#8684), read by `Aiur.Accounts.Smart`."
  use Ecto.Schema
  import Ecto.Changeset

  @primary_key false
  embedded_schema do
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-reference config-configuration-agent-00 agent.smart.promote_within_hours | number | 48 | Under `account_selection: smart`, an account whose reset is this many hours away or fewer can be promoted ahead of the static order as `expiring`. See [Smart selection](/concepts/headroom-dispatch#smart-selection). |
    field(:promote_within_hours, :float, default: 48.0)
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-reference config-configuration-agent-00 agent.smart.promote_waste_percent | number | 15 | Under `account_selection: smart`, the projected unused percent at reset that promotes an account inside `promote_within_hours`. It stays promoted until the projection falls below half this value. |
    field(:promote_waste_percent, :float, default: 15.0)
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-reference config-configuration-agent-00 agent.smart.risk_margin | number | 0.1 | Under `account_selection: smart`, an account is `at_risk` (demoted) when it would run dry before `hours_to_reset * (1 - risk_margin)`. It stays demoted until it would last to its reset. Between 0 and 1. |
    field(:risk_margin, :float, default: 0.1)
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-reference config-configuration-agent-00 agent.smart.recompute_seconds | integer | 300 | Under `account_selection: smart`, how long one computed order is reused before the accounts are classified again. |
    field(:recompute_seconds, :integer, default: 300)
    # credo:disable-for-next-line Credo.Check.Readability.MaxLineLength
    # @config-reference config-configuration-agent-00 agent.smart.at_risk_before_metered | boolean | false | Under `account_selection: smart`, rank `at_risk` subscription accounts ahead of pay-per-token (`metered`) sources instead of after them. |
    field(:at_risk_before_metered, :boolean, default: false)
  end

  @spec changeset(%__MODULE__{}, map()) :: Ecto.Changeset.t()
  def changeset(schema, attrs) do
    schema
    |> cast(attrs, [:promote_within_hours, :promote_waste_percent, :risk_margin, :recompute_seconds, :at_risk_before_metered], empty_values: [])
    |> validate_number(:promote_within_hours, greater_than_or_equal_to: 0)
    |> validate_number(:promote_waste_percent, greater_than_or_equal_to: 0, less_than_or_equal_to: 100)
    |> validate_number(:risk_margin, greater_than_or_equal_to: 0, less_than: 1)
    |> validate_number(:recompute_seconds, greater_than_or_equal_to: 0)
  end
end
