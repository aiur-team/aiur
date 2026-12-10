defmodule Aiur.Capacity.Projection do
  @moduledoc """
  Projects one account's usage to its reset (#8683).

  The planning window is the longest window that has a reset time. Every figure
  is `nil` when an input it needs is unknown (stale reading, no reset, no
  learned burn) — never `0`.
  """

  alias Aiur.Capacity.Ledger

  @order ~w(monthly seven_day weekly five_hour short)
  @keys [:resets_at, :hours_to_reset, :burn_percent_per_hour, :projected_waste_percent, :dry_in_hours]

  @type t :: %{
          resets_at: DateTime.t() | nil,
          hours_to_reset: float() | nil,
          burn_percent_per_hour: float() | nil,
          projected_waste_percent: float() | nil,
          dry_in_hours: float() | nil
        }

  @doc "Project `reading` (a headroom reading) given the learned burn per agent-hour and the running agent count."
  @spec project(map() | nil, number() | nil, non_neg_integer(), DateTime.t()) :: t()
  def project(%{stale: true}, _burn, _running, _now), do: unknown()

  def project(%{windows: windows, resets: %{} = resets}, burn, running, now) when is_map(windows) do
    case Enum.find(@order, &(match?(%DateTime{}, resets[&1]) and DateTime.compare(resets[&1], now) == :gt and is_number(windows[&1]))) do
      nil -> unknown()
      window -> figures(100.0 - min(max(windows[window], 0), 100), resets[window], burn, running, now)
    end
  end

  def project(_reading, _burn, _running, _now), do: unknown()

  @doc """
  Project one dispatch candidate: its burn is the ledger's learned burn, else the policy's
  `default_burn_percent_per_hour`; its running count is its open window holds in `ledger`.
  """
  @spec for_candidate(map(), map() | nil, Ledger.t() | nil, map(), DateTime.t()) :: t()
  def for_candidate(candidate, reading, ledger, policy, now) do
    account = candidate.account || "default"
    burn = (ledger && Ledger.learned_burn(ledger, candidate.backend, account)) || Map.get(policy, :default_burn_percent_per_hour)
    running = if ledger, do: Enum.count(Map.values(ledger.holds), &(&1.kind == :window and is_nil(&1.folded_at) and &1.backend == candidate.backend and &1.account == account)), else: 0
    project(reading, burn, running, now)
  end

  defp figures(remaining, resets_at, burn, running, now) do
    hours = max(DateTime.diff(resets_at, now, :second), 0) / 3600
    rate = if is_number(burn), do: burn * max(running, 1)

    %{
      resets_at: resets_at,
      hours_to_reset: hours,
      burn_percent_per_hour: rate,
      projected_waste_percent: rate && max(0.0, remaining - rate * hours),
      dry_in_hours: if(rate && rate > 0, do: remaining / rate)
    }
  end

  defp unknown, do: Map.new(@keys, &{&1, nil})
end
