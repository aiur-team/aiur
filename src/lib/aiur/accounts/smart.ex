defmodule Aiur.Accounts.Smart do
  @moduledoc """
  Pure ranking for `agent.account_selection: smart` (#8684).

  Input is the candidates in static `agent.priority` order, each with its
  projection to reset (`Aiur.Capacity.Projection`). Output is the effective
  order, with a class and reason for every entry. Like `Aiur.Accounts.Headroom`
  it reads no config, process state or files.

  ## Classes, best first

    1. `:expiring`: resets within `promote_within_hours` and would leave at
       least `promote_waste_percent` unused. Soonest reset first.
    2. `:healthy`: a known projection that is neither expiring nor at risk.
    3. `:unknown`: a stale or missing reading, no reset time or no burn. It is
       never expiring and never ahead of a known healthy entry.
    4. `:metered`: a `billing: prepaid|metered` or `last_resort` source.
    5. `:at_risk`: would run dry before `hours_to_reset * (1 - risk_margin)`.
       `at_risk_before_metered: true` swaps classes 4 and 5.
    6. `:exhausted`: no usage left. Never chosen.

  Ties keep the static order.

  ## Hysteresis

  `previous` is an entry's class from the last computation. An `:expiring`
  entry stays expiring until its waste falls below half the threshold; an
  `:at_risk` entry stays at risk until it would last to its reset.
  """

  @type class :: :expiring | :healthy | :unknown | :metered | :at_risk | :exhausted

  @typedoc "One candidate. `key` identifies it across computations (for hysteresis)."
  @type entry :: %{
          required(:candidate) => map(),
          required(:key) => term(),
          required(:projection) => map() | nil,
          optional(:metered) => boolean(),
          optional(:exhausted) => boolean()
        }

  @typedoc "A classification. `reset` (hours to reset) orders `:expiring` entries."
  @type verdict :: %{class: class(), reason: String.t(), reset: number() | nil}

  @defaults %{promote_within_hours: 48.0, promote_waste_percent: 15.0, risk_margin: 0.1, at_risk_before_metered: false}

  @doc "The default settings, as `agent.smart` ships them."
  @spec defaults() :: map()
  def defaults, do: @defaults

  @doc "Classifies and orders `entries`, best first. `previous` maps an entry key to its last class."
  @spec rank([entry()], map(), %{optional(term()) => class()}) :: [map()]
  def rank(entries, settings \\ %{}, previous \\ %{}) when is_list(entries) do
    entries
    |> Enum.map(&Map.merge(&1, classify(&1, settings, Map.get(previous, &1.key))))
    |> order(settings)
  end

  @doc "Orders classified entries (each carrying `class` and `reset`), best first; ties keep input order."
  @spec order([map()], map()) :: [map()]
  def order(classified, settings \\ %{}) do
    swap? = Map.get(settings, :at_risk_before_metered) == true

    classified
    |> Enum.with_index()
    |> Enum.sort_by(fn {entry, index} -> {tier(entry.class, swap?), if(entry.class == :expiring, do: entry.reset, else: 0), index} end)
    |> Enum.map(&elem(&1, 0))
  end

  @doc "One entry's class, reason and hours to reset."
  @spec classify(entry(), map(), class() | nil) :: verdict()
  def classify(entry, settings \\ %{}, previous \\ nil) do
    settings = Map.merge(@defaults, settings)
    projection = Map.get(entry, :projection) || %{}
    reset = projection[:hours_to_reset]
    {class, reason} = class(entry, projection, reset, settings, previous)
    %{class: class, reason: reason, reset: reset}
  end

  defp class(%{exhausted: true}, _projection, _reset, _settings, _previous), do: {:exhausted, "no usage left"}
  defp class(%{metered: true}, _projection, _reset, _settings, _previous), do: {:metered, "pay-per-token source"}

  defp class(_entry, projection, reset, settings, previous) do
    waste = projection[:projected_waste_percent]
    dry = projection[:dry_in_hours]

    cond do
      not is_number(reset) -> {:unknown, "no fresh reading with a reset time"}
      not is_number(projection[:burn_percent_per_hour]) -> {:unknown, "no learned burn rate"}
      at_risk?(dry, reset, settings, previous) -> {:at_risk, "runs dry in #{fmt(dry)}h, resets in #{fmt(reset)}h"}
      expiring?(waste, reset, settings, previous) -> {:expiring, "resets in #{fmt(reset)}h with #{fmt(waste)}% unused"}
      true -> {:healthy, "on track to its reset in #{fmt(reset)}h"}
    end
  end

  # Leaving at_risk needs the account to last the whole window, not just the margin.
  defp at_risk?(dry, _reset, _settings, _previous) when not is_number(dry), do: false
  defp at_risk?(dry, reset, _settings, :at_risk), do: dry < reset
  defp at_risk?(dry, reset, settings, _previous), do: dry < reset * (1 - settings.risk_margin)

  # Leaving expiring needs the projected waste to fall below half the threshold.
  defp expiring?(waste, reset, settings, previous) do
    threshold = if previous == :expiring, do: settings.promote_waste_percent / 2, else: settings.promote_waste_percent
    is_number(waste) and reset <= settings.promote_within_hours and waste >= threshold
  end

  defp tier(:expiring, _swap?), do: 0
  defp tier(:healthy, _swap?), do: 1
  defp tier(:unknown, _swap?), do: 2
  defp tier(:metered, swap?), do: if(swap?, do: 4, else: 3)
  defp tier(:at_risk, swap?), do: if(swap?, do: 3, else: 4)
  defp tier(:exhausted, _swap?), do: 5

  defp fmt(value) when is_number(value), do: value |> round() |> Integer.to_string()
end
