defmodule Aiur.CodingAgent.SmartDispatch do
  @moduledoc """
  Claim-time ordering for `agent.account_selection: smart` (#8684).

  `Aiur.CodingAgent.HeadroomDispatch` builds the candidates, reads usage and
  applies `CapacityGate.evaluate/3` exactly as for `headroom`. This module then
  orders the allowed candidates with the pure ranker `Aiur.Accounts.Smart`
  instead of by backend, and returns the ranking in the headroom shape so the
  rest of the dispatch (selection reason, status rows, exploration) is shared.

  Each account's class is cached for `agent.smart.recompute_seconds` with its
  `computed_at`; the previous class feeds the ranker's hysteresis. A cached
  class never outlives a reading that shows the account exhausted.
  """

  alias Aiur.Accounts.{Headroom, Smart}
  alias Aiur.Capacity.{LedgerStore, Projection}
  alias Aiur.CodingAgent.CapacityGate
  alias Aiur.Config

  @billed ["metered", "prepaid"]

  @doc """
  Orders `candidates` (already allowed, in static priority order). Returns
  `{:ok, chosen, ranked}` or `{:error, :all_exhausted, ranked}`, where each
  ranked entry is a `Headroom` score with a `:smart` map (`class`, `reason`,
  `computed_at`).

  Options: `:now`, `:smart` (settings map, default `agent.smart`),
  `:capacity_policy`, `:capacity_ledger`, `:smart_cache` (cache name) and
  `:persist` (`false` reads the cache without writing it).
  """
  @spec select([map()], map(), keyword()) :: {:ok, map(), [map()]} | {:error, :all_exhausted, [map()]}
  def select(candidates, readings, opts \\ []) do
    now = Keyword.get(opts, :now, DateTime.utc_now())
    settings = Keyword.get_lazy(opts, :smart, &settings/0)
    scored = Headroom.rank(candidates, readings) |> Enum.sort_by(&{deferred?(&1), &1.index})
    cached = :persistent_term.get(cache_key(opts), %{})
    stale = Enum.reject(scored, &fresh?(cached[Headroom.key(&1.candidate)], &1, settings, now))
    cached = if stale == [], do: cached, else: recompute(stale, readings, cached, settings, now, opts)

    ranked =
      scored
      |> Enum.map(&Map.put(&1, :smart, verdict(&1, cached)))
      |> Enum.map(&Map.merge(&1, Map.take(&1.smart, [:class, :reset])))
      |> Smart.order(settings)
      |> Enum.with_index()
      |> Enum.map(fn {entry, index} -> entry |> Map.drop([:class, :reset]) |> Map.put(:index, index) end)

    case Enum.find(ranked, &(&1.smart.class != :exhausted)) do
      nil -> {:error, :all_exhausted, ranked}
      chosen -> {:ok, chosen, ranked}
    end
  end

  @doc "Forgets the cached classes. Pass the same `:smart_cache` name the selection used."
  @spec reset(keyword()) :: :ok
  def reset(opts \\ []) do
    :persistent_term.erase(cache_key(opts))
    :ok
  end

  # Classifies the candidates whose cached class expired; other accounts keep theirs.
  defp recompute(scored, readings, cached, settings, now, opts) do
    policy = Keyword.get_lazy(opts, :capacity_policy, &CapacityGate.policy/0)
    ledger = Keyword.get_lazy(opts, :capacity_ledger, fn -> LedgerStore.ledger(CapacityGate.store(opts)) end)

    fresh =
      Map.new(scored, fn %{candidate: candidate} = score ->
        key = Headroom.key(candidate)

        entry = %{
          candidate: candidate,
          key: key,
          projection: Projection.for_candidate(candidate, Map.get(readings, key), ledger, policy, now),
          metered: metered?(policy, candidate.backend),
          exhausted: score.status == :exhausted
        }

        verdict = Smart.classify(entry, settings_for_ranker(settings), get_in(cached, [key, :class]))
        {key, Map.put(verdict, :computed_at, now)}
      end)

    cached = Map.merge(cached, fresh)
    if Keyword.get(opts, :persist, true), do: :persistent_term.put(cache_key(opts), cached)
    cached
  end

  # Within a class, a recently explored unknown and a window at 10% or less go last, as headroom ranks them.
  defp deferred?(%{status: status, explored: explored}), do: status == :low or (status == :unknown and explored)

  # A cached class still never chooses an account the current reading shows exhausted.
  defp verdict(%{status: :exhausted}, _cached), do: %{class: :exhausted, reason: "no usage left", reset: nil, computed_at: nil}
  defp verdict(%{candidate: candidate}, cached), do: Map.fetch!(cached, Headroom.key(candidate))

  # An account cached as exhausted whose reading recovered is classified again at once.
  defp fresh?(%{class: :exhausted}, %{status: status}, _settings, _now) when status != :exhausted, do: false
  defp fresh?(%{computed_at: %DateTime{} = at}, _score, settings, now), do: DateTime.diff(now, at, :second) < recompute_seconds(settings)
  defp fresh?(_missing, _score, _settings, _now), do: false

  defp metered?(policy, backend) do
    source = Map.get(Map.get(policy, :sources) || %{}, backend) || %{}
    to_string(Map.get(source, :billing)) in @billed or Map.get(source, :last_resort) == true
  end

  defp settings_for_ranker(settings), do: settings |> Map.take(Map.keys(Smart.defaults())) |> Map.reject(fn {_key, value} -> is_nil(value) end)

  defp recompute_seconds(settings), do: Map.get(settings, :recompute_seconds) || 300

  defp cache_key(opts), do: {__MODULE__, Keyword.get(opts, :smart_cache, :default)}

  defp settings do
    Config.settings!().agent.smart |> Map.from_struct()
  rescue
    _ -> %{}
  end
end
