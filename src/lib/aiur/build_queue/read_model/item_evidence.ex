defmodule Aiur.BuildQueue.ReadModel.ItemEvidence do
  @moduledoc "Per-item age of carried-forward state and the marker write it is still waiting for."

  @doc """
  When `projection` cannot be read from the current observation, returns the member's last
  known projection and the time it was observed; otherwise the projection and `nil`.
  """
  @spec carry(map(), String.t(), map(), boolean()) :: {map(), integer() | nil}
  def carry(projection, id, state, current?) do
    case Map.get(Map.get(state, :last_known, %{}), id) do
      {known, observed_at_ms} ->
        if not current? or Map.get(projection, :reason) == :observation_unavailable,
          do: {known, observed_at_ms},
          else: {projection, nil}

      nil ->
        {projection, nil}
    end
  end

  @doc "A carried item keeps its state for display, but nothing may treat it as startable."
  @spec verdict(atom(), integer() | nil) :: atom()
  def verdict(verdict, nil), do: verdict
  def verdict(_verdict, _carried_at), do: :unknown

  @spec stale(integer() | nil, integer()) :: map() | nil
  def stale(nil, _now), do: nil
  def stale(observed_at_ms, now), do: %{observed_at: DateTime.from_unix!(observed_at_ms, :millisecond), age_ms: max(now - observed_at_ms, 0)}

  @spec pending_write(String.t(), [map()], integer()) :: map() | nil
  def pending_write(id, writes, now) do
    case Enum.find(writes, &(&1.issue_id == id)) do
      nil ->
        nil

      write ->
        %{
          action: write.action,
          since: DateTime.from_unix!(write.since_ms, :millisecond),
          age_ms: max(now - write.since_ms, 0),
          attempts: write.attempts,
          last_error: write.last_error
        }
    end
  end
end
