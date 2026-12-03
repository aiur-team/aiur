defmodule Aiur.ExecutorWakeInbox.FastForward do
  @moduledoc false

  alias Aiur.ExecutorWakeInbox.Storage

  @spec run(map(), String.t(), non_neg_integer(), (map(), String.t(), [map()], non_neg_integer() -> {:ok, map()} | {:error, term()})) :: {term(), map()}
  def run(state, consumer_id, wake_id, acknowledge) do
    state = Storage.refresh_cursor(state)

    case Storage.durable_records(state) do
      {:ok, durable} -> fast_forward_durable(state, consumer_id, wake_id, durable, acknowledge)
      {:error, _reason} = error -> {error, state}
    end
  end

  defp fast_forward_durable(state, consumer_id, wake_id, durable, acknowledge) do
    records = Enum.filter(durable, &(&1["wake_id"] > state.cursor))
    latest_wake_id = durable |> Enum.map(& &1["wake_id"]) |> Enum.max(fn -> state.cursor end)

    cond do
      wake_id <= state.cursor ->
        fast_forward_already_seen(state, consumer_id, wake_id, length(records), acknowledge)

      wake_id > latest_wake_id ->
        {{:error, :journal_reset}, state}

      not Enum.any?(durable, &(&1["wake_id"] == wake_id)) ->
        {{:error, {:wake_not_found, wake_id}}, state}

      true ->
        fast_forward_existing_prefix(state, consumer_id, records, wake_id, acknowledge)
    end
  end

  defp fast_forward_already_seen(state, consumer_id, wake_id, pending_count, acknowledge) do
    case acknowledge.(state, consumer_id, [], state.cursor) do
      {:ok, updated_state} ->
        result = {:ok, %{from: state.cursor, through: max(wake_id, state.cursor), acknowledged_count: 0, pending_count: pending_count}}
        {result, updated_state}

      {:error, _reason} = error ->
        {error, state}
    end
  end

  # `fast_forward_durable/4` has already proven that `wake_id` is present in the
  # durable log and sits above the cursor, so the split below always covers it.
  defp fast_forward_existing_prefix(state, consumer_id, records, wake_id, acknowledge) do
    {covered, remaining} = Enum.split_while(records, &(&1["wake_id"] <= wake_id))

    case acknowledge.(state, consumer_id, covered, wake_id) do
      {:ok, updated_state} ->
        result =
          {:ok,
           %{
             from: state.cursor,
             through: wake_id,
             acknowledged_count: length(covered),
             pending_count: length(remaining)
           }}

        {result, updated_state}

      {:error, _reason} = error ->
        {error, state}
    end
  end
end
