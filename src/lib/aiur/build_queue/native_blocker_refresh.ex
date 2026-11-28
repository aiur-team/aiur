defmodule Aiur.BuildQueue.NativeBlockerRefresh do
  @moduledoc false

  @base_backoff_ms 1_000

  @spec handle_info(term(), map(), (map() -> map())) :: {:noreply, map()}
  def handle_info({:native_blockers_refreshed, id, {:ok, _issue}}, state, request) do
    refreshes = state.blocker_refreshes
    in_flight = MapSet.delete(refreshes.in_flight, id)
    failures = Map.delete(refreshes.failures, id)

    request.(%{state | blocker_refreshes: %{in_flight: in_flight, failures: failures}})
    |> then(&{:noreply, &1})
  end

  def handle_info({:native_blockers_refreshed, id, _error}, state, _request) do
    refreshes = state.blocker_refreshes
    in_flight = MapSet.delete(refreshes.in_flight, id)

    if MapSet.member?(refreshes.in_flight, id) do
      now_ms = state.clock.()
      max_backoff_ms = state.settings.build_queue.reconcile_interval_seconds * 1_000

      failures =
        Map.update(refreshes.failures, id, %{attempts: 1, retry_after_ms: now_ms + @base_backoff_ms}, fn failure ->
          attempts = failure.attempts + 1
          delay_ms = min(@base_backoff_ms * Integer.pow(2, min(attempts - 1, 30)), max_backoff_ms)
          %{attempts: attempts, retry_after_ms: now_ms + delay_ms}
        end)

      {:noreply, %{state | blocker_refreshes: %{in_flight: in_flight, failures: failures}}}
    else
      {:noreply, state}
    end
  end

  def handle_info(_message, state, _request), do: {:noreply, state}

  @spec request(map(), map(), pid()) :: map()
  def request(state, native_blockers, server) do
    refreshes = state.blocker_refreshes
    now_ms = state.clock.()
    cap = state.settings.tracker.github.max_inflight_per_endpoint
    slots = max(cap - MapSet.size(refreshes.in_flight), 0)

    missing =
      for {id, {:unknown, :blockers_not_observed}} <- native_blockers,
          not MapSet.member?(refreshes.in_flight, id),
          retry_ready?(Map.get(refreshes.failures, id), now_ms),
          do: id

    in_flight =
      if slots > 0 and tracker_available?(state.tracker) do
        missing
        |> Enum.take(slots)
        |> Enum.reduce(refreshes.in_flight, &start_refresh(state.tracker, server, &1, &2))
      else
        refreshes.in_flight
      end

    %{state | blocker_refreshes: %{refreshes | in_flight: in_flight}}
  end

  defp retry_ready?(nil, _now_ms), do: true
  defp retry_ready?(%{retry_after_ms: retry_after_ms}, now_ms), do: now_ms >= retry_after_ms

  defp tracker_available?(tracker),
    do: tracker && Code.ensure_loaded?(tracker) && function_exported?(tracker, :hydrate_blocked_by, 1)

  defp start_refresh(tracker, server, id, pending) do
    issue = %Aiur.Issue{id: id, identifier: id, title: "", state: "todo"}

    case Task.Supervisor.start_child(Aiur.TaskSupervisor, fn -> send_result(tracker, issue, server, id) end) do
      {:ok, _pid} -> MapSet.put(pending, id)
      {:error, _reason} -> pending
    end
  end

  defp send_result(tracker, issue, server, id) do
    result =
      try do
        case tracker.hydrate_blocked_by(issue) do
          {:ok, _issue} = success -> success
          {:error, _reason} = error -> error
          other -> {:error, {:unexpected_result, other}}
        end
      rescue
        error -> {:error, {:exception, error}}
      catch
        kind, reason -> {:error, {kind, reason}}
      end

    send(server, {:native_blockers_refreshed, id, result})
  end
end
