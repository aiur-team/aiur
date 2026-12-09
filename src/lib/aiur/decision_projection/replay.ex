defmodule Aiur.DecisionProjection.Replay do
  @moduledoc false

  alias Aiur.{Decision, DecisionEvent, DecisionProjection, Journal}
  alias Aiur.DecisionEvent.Unrecognized

  @type record :: Decision.t() | DecisionEvent.t() | Unrecognized.t()
  @type entry :: {pos_integer(), {record(), binary()}}
  @type rejected :: {pos_integer(), term(), binary()}
  @type apply_record :: (DecisionProjection.projection(), record() -> {:ok, DecisionProjection.projection()} | {:error, term()})

  @spec prefix([record()], apply_record()) :: {DecisionProjection.projection(), Journal.corruption() | nil}
  def prefix(records, apply_record) do
    records
    |> Enum.with_index(1)
    |> Enum.reduce_while({empty_projection(), MapSet.new(), nil}, fn {record, line}, {projection, seen_ids, nil} ->
      case apply_checked(record, projection, seen_ids, apply_record) do
        {:ok, next, seen_ids} -> {:cont, {next, seen_ids, nil}}
        {:error, reason} -> {:halt, {projection, seen_ids, {:corrupt, line, reason}}}
      end
    end)
    |> then(fn {projection, _seen_ids, corruption} -> {projection, corruption} end)
  end

  @spec salvage([entry()], apply_record()) :: {DecisionProjection.projection(), [entry()], [rejected()]}
  def salvage(entries, apply_record) do
    entries
    |> Enum.reduce({empty_projection(), MapSet.new(), [], []}, fn {line, {record, raw}} = entry, {projection, seen_ids, kept, bad} ->
      case apply_checked(record, projection, seen_ids, apply_record) do
        {:ok, next, seen_ids} -> {next, seen_ids, [entry | kept], bad}
        {:error, reason} -> {projection, seen_ids, kept, [{line, reason, raw} | bad]}
      end
    end)
    |> then(fn {projection, _seen_ids, kept, bad} -> {projection, Enum.reverse(kept), Enum.reverse(bad)} end)
  end

  defp apply_checked(record, projection, seen_ids, apply_record) do
    with {:ok, seen_ids} <- reserve_event_identity(record, seen_ids),
         {:ok, next} <- apply_record.(projection, record) do
      {:ok, next, seen_ids}
    else
      {:error, reason} -> {:error, {:invalid_transition, reason}}
    end
  end

  defp empty_projection, do: %{current: %{}, history: %{}, audit_history: %{}}

  defp reserve_event_identity(%DecisionEvent{event_id: event_id}, seen_ids) do
    if MapSet.member?(seen_ids, event_id) do
      {:error, :duplicate_event_id}
    else
      {:ok, MapSet.put(seen_ids, event_id)}
    end
  end

  # An unrecognized event still occupies its event id, so replaying one twice
  # is duplication exactly as it is for a known event.
  defp reserve_event_identity(%Unrecognized{event_id: event_id}, seen_ids) do
    if MapSet.member?(seen_ids, event_id) do
      {:error, :duplicate_event_id}
    else
      {:ok, MapSet.put(seen_ids, event_id)}
    end
  end

  defp reserve_event_identity(%Decision{}, seen_ids), do: {:ok, seen_ids}
  defp reserve_event_identity(_other, _seen_ids), do: {:error, :unknown_record}
end
