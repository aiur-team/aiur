defmodule Aiur.CodingAgent.DispatchOrder do
  @moduledoc """
  The candidate list and ranking of a headroom or smart claim, shared by
  `Aiur.CodingAgent.HeadroomDispatch` and the capacity view so both report one order.
  """

  alias Aiur.Accounts.Headroom
  alias Aiur.CodingAgent.{HeadroomDispatch, PriorityOrder, RouteCredentials, SmartDispatch}
  alias Aiur.Config
  alias Aiur.Config.RoutingValue

  @doc "The candidates of `routes`, expanded per account, in static `agent.priority` order."
  @spec candidates([String.t()], keyword()) :: [map()]
  def candidates(routes, opts) do
    routes
    |> Enum.map(&RoutingValue.strip_account/1)
    |> Enum.uniq()
    |> order_by_priority(opts)
    |> Enum.flat_map(&HeadroomDispatch.expand(&1, &1, opts))
    |> PriorityOrder.order(opts)
  end

  @doc "`candidates/2` without routes that lack a credential; like dispatch, falls back to `agent.kind` when none remain."
  @spec fleet_candidates([String.t()], keyword()) :: [map()]
  def fleet_candidates(routes, opts) do
    case Enum.filter(routes, &RouteCredentials.usable?(&1, opts)) do
      [] -> candidates([Keyword.get_lazy(opts, :default_backend, &Config.agent_kind/0)], opts)
      usable -> candidates(usable, opts)
    end
  end

  @doc "Ranks the allowed candidates under `policy` and picks the first that is not exhausted."
  @spec select(String.t() | nil, [map()], map(), keyword()) :: {:ok, map(), [map()]} | {:error, :all_exhausted, [map()]}
  def select("smart", allowed, readings, opts), do: SmartDispatch.select(allowed, readings, opts)

  # Backend order is the preference; headroom picks its account; exhausted backends fall through.
  def select(_headroom, allowed, readings, _opts) do
    ranked =
      allowed
      |> Enum.chunk_by(&{&1.priority_index, &1.backend})
      |> Enum.flat_map(&Headroom.rank(&1, readings))
      |> Enum.with_index()
      |> Enum.map(fn {candidate, index} -> %{candidate | index: index} end)

    case Enum.find(ranked, &(&1.status != :exhausted)) do
      nil -> {:error, :all_exhausted, ranked}
      chosen -> {:ok, chosen, ranked}
    end
  end

  # Ties keep `agent.priority` order. A level's route list is stable-sorted by
  # its backend's priority position; backends the priority omits go last.
  defp order_by_priority(routes, opts) do
    priority = Keyword.get_lazy(opts, :priority_backends, &configured_priority_backends/0)
    Enum.sort_by(routes, fn route -> Enum.find_index(priority, &(&1 == RoutingValue.routing_backend(route))) || length(priority) end)
  end

  defp configured_priority_backends do
    Config.agent_priority_backends()
  rescue
    _ -> []
  end
end
