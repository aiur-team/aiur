defmodule Aiur.BuildQueue.NativeBlockerRefresh do
  @moduledoc false

  @spec handle_info(term(), map(), (map() -> map())) :: {:noreply, map()}
  def handle_info({:native_blockers_refreshed, id}, state, request) do
    {:noreply, request.(Map.update!(state, :blocker_refreshes, &MapSet.delete(&1, id)))}
  end

  def handle_info(_message, state, _request), do: {:noreply, state}

  @spec request(module() | nil, MapSet.t(String.t()), map(), pid()) :: MapSet.t(String.t())
  def request(tracker, pending, native_blockers, server) do
    missing =
      for {id, {:unknown, :blockers_not_observed}} <- native_blockers,
          not MapSet.member?(pending, id),
          do: id

    if tracker && Code.ensure_loaded?(tracker) && function_exported?(tracker, :hydrate_blocked_by, 1) do
      Enum.reduce(missing, pending, &start_refresh(tracker, server, &1, &2))
    else
      pending
    end
  end

  defp start_refresh(tracker, server, id, pending) do
    issue = %Aiur.Issue{id: id, identifier: id, title: "", state: "todo"}

    case Task.Supervisor.start_child(Aiur.TaskSupervisor, fn -> hydrate(tracker, issue, server, id) end) do
      {:ok, _pid} -> MapSet.put(pending, id)
      {:error, _reason} -> pending
    end
  end

  defp hydrate(tracker, issue, server, id) do
    tracker.hydrate_blocked_by(issue)
  after
    send(server, {:native_blockers_refreshed, id})
  end
end
