defmodule Aiur.BuildQueue.Evidence do
  @moduledoc "In-memory evidence kept between reconciliations: first missing-marker observations and last known item states."

  @doc "Remembers when each member was first observed without its marker; an unavailable observation neither adds nor clears."
  @spec marker_misses(map(), [map()], map()) :: map()
  def marker_misses(previous, projections, observations) do
    for %{issue_id: id, reason: reason} <- projections, reason in [:marker_missing, :observation_unavailable], reduce: %{} do
      acc ->
        case {previous[id], reason, observations[id]} do
          {nil, :marker_missing, %{observed_at_ms: at}} -> Map.put(acc, id, at)
          {nil, _, _} -> acc
          {at, _, _} -> Map.put(acc, id, at)
        end
    end
  end

  @doc "Keeps each member's last observed projection, with the time of the observation behind it."
  @spec last_known(map(), [map()], map()) :: map()
  def last_known(previous, projections, observations) do
    Map.new(projections, fn %{issue_id: id} = projection ->
      case observations[id] do
        %{observed_at_ms: at, open?: open?} when open? != :unknown and projection.state != :unknown -> {id, {projection, at}}
        _ -> {id, previous[id]}
      end
    end)
    |> Map.reject(fn {_id, known} -> is_nil(known) end)
  end
end
