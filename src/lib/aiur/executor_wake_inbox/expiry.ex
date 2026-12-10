defmodule Aiur.ExecutorWakeInbox.Expiry do
  @moduledoc false

  require Logger

  alias Aiur.ExecutorWakeInbox.Storage
  alias Aiur.Gateway.Identity
  alias Aiur.JsonStore

  @age_seconds 24 * 60 * 60
  @interval_ms 60 * 60_000
  @topic "system.executor.wakes_expired"

  @spec schedule() :: reference()
  def schedule, do: Process.send_after(self(), :expire_wakes, @interval_ms)

  @spec run(map(), DateTime.t()) :: map()
  def run(state, now) do
    case Storage.unread_records(state) do
      {:ok, unread, state} ->
        prefix = unread |> Enum.sort_by(& &1["wake_id"]) |> Enum.take_while(&expired?(&1, now))
        expire_prefix(state, prefix, now)

      {:error, reason} ->
        log_failure(state, reason)
    end
  end

  defp expired?(record, now) do
    with value when is_binary(value) <- record["last_seen_at"] || record["first_seen_at"],
         {:ok, at, _offset} <- DateTime.from_iso8601(value) do
      DateTime.diff(now, at) >= @age_seconds
    else
      _ -> false
    end
  end

  defp expire_prefix(state, [], _now), do: state

  defp expire_prefix(state, prefix, now) do
    through = List.last(prefix)["wake_id"]
    retired = Enum.reject(prefix, &(&1["topic"] == @topic))

    case ensure_summary(state, retired, through, now) do
      {:ok, state} -> advance_cursor(state, through)
      {:error, reason} -> log_failure(state, reason)
    end
  end

  defp advance_cursor(state, through) do
    cursor = max(Storage.current_cursor(state), through)

    case JsonStore.write(state.cursor_path, %{"last_seen_wake_id" => cursor}) do
      :ok -> Storage.trim_consumed(%{state | cursor: cursor})
      {:error, reason} -> log_failure(state, reason)
    end
  end

  defp ensure_summary(state, [], _through, _now), do: {:ok, state}

  defp ensure_summary(state, retired, through, now) do
    # The summary is committed before advancing the cursor. If the daemon
    # stopped between the two writes, reuse the durable summary on retry.
    if Enum.any?(state.records, &(&1["topic"] == @topic and &1["expired_through"] == through)) do
      {:ok, state}
    else
      next_id = Enum.max([state.next_wake_id - 1 | Enum.map(state.records, & &1["wake_id"])]) + 1
      record = summary(retired, through, now, next_id)

      with {:ok, state} <- Storage.append_records(state, [record]) do
        {:ok, %{state | next_wake_id: next_id + 1}}
      end
    end
  end

  defp summary(retired, through, now, id) do
    at = DateTime.to_iso8601(now)
    count = length(retired)
    first = hd(retired)["wake_id"]
    %{gateway_id: gateway_id, gateway_label: gateway_label} = Identity.current()

    %{
      "wake_id" => id,
      "event_id" => nil,
      "gateway_id" => gateway_id,
      "gateway_label" => gateway_label,
      "topic" => @topic,
      "topic_class" => @topic,
      "count" => 1,
      "expired_count" => count,
      "expired_from" => first,
      "expired_through" => through,
      "first_seen_at" => at,
      "last_seen_at" => at,
      "needs_attention" => true,
      "message" => "Expired #{count} unread Executor wakes at least 24 hours old (journal ids #{first}–#{through}). Check current Commands and attentions for unresolved work."
    }
  end

  defp log_failure(state, reason) do
    Logger.warning("aiur_executor_wake_inbox phase=expiry_failed reason=#{inspect(reason)}")
    state
  end
end
