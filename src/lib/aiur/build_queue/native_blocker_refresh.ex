defmodule Aiur.BuildQueue.NativeBlockerRefresh do
  @moduledoc """
  Refreshes native GitHub blocker evidence for queue members whose blockers are not cached.

  A failing read backs off per ticket. After 3 failed tries, or 15 minutes of failing, the read
  falls back to the REST issue-dependencies endpoint (#8829). When both reads have failed for 30
  minutes, one attention is raised and the ticket fails open: its last observed blocker set
  stands, or none if no set was ever observed. Until then the hold names its age and next try.
  """

  alias Aiur.BuildQueue.ReadModel.NativeBlockers
  alias Aiur.Signal

  @base_backoff_ms 1_000
  @rest_after_attempts 3
  @rest_after_ms :timer.minutes(15)
  @fail_open_after_ms :timer.minutes(30)
  @rest_fresh_ms :timer.minutes(5)

  @spec new() :: map()
  def new, do: %{in_flight: MapSet.new(), failures: %{}, observed: %{}, alerted: MapSet.new()}

  @spec handle_info(term(), map(), (map() -> map())) :: {:noreply, map()}
  def handle_info({:native_blockers_refreshed, id, {:ok, issue}}, state, request),
    do: handle_info({:native_blockers_refreshed, id, {:ok, issue}, :native}, state, request)

  def handle_info({:native_blockers_refreshed, id, error}, state, request),
    do: handle_info({:native_blockers_refreshed, id, error, :native}, state, request)

  def handle_info({:native_blockers_refreshed, id, {:ok, issue}, source}, state, request) do
    refreshes = refreshes(state)
    resolve_alert(id, refreshes)
    observed = Map.put(refreshes.observed, id, %{blocked_by: blocked_by(issue), at_ms: state.clock.(), source: source})

    refreshes = %{
      refreshes
      | in_flight: MapSet.delete(refreshes.in_flight, id),
        failures: Map.delete(refreshes.failures, id),
        observed: observed,
        alerted: MapSet.delete(refreshes.alerted, id)
    }

    request.(%{state | blocker_refreshes: refreshes}) |> then(&{:noreply, &1})
  end

  def handle_info({:native_blockers_refreshed, id, {:error, reason}, source}, state, _request) do
    refreshes = refreshes(state)

    if MapSet.member?(refreshes.in_flight, id) do
      failures = Map.put(refreshes.failures, id, failure(Map.get(refreshes.failures, id), state, reason, source))
      {:noreply, %{state | blocker_refreshes: %{refreshes | in_flight: MapSet.delete(refreshes.in_flight, id), failures: failures}}}
    else
      {:noreply, state}
    end
  end

  def handle_info({:native_blockers_refreshed, id, other, source}, state, request),
    do: handle_info({:native_blockers_refreshed, id, {:error, {:unexpected_result, other}}, source}, state, request)

  def handle_info(_message, state, _request), do: {:noreply, state}

  @spec request(map(), map(), pid()) :: map()
  def request(state, native_blockers, server) do
    refreshes = refreshes(state)
    now_ms = state.clock.()
    cap = state.settings.tracker.github.max_inflight_per_endpoint
    slots = max(cap - MapSet.size(refreshes.in_flight), 0)

    missing =
      for {id, {:unknown, _reason}} <- native_blockers,
          not MapSet.member?(refreshes.in_flight, id),
          retry_ready?(Map.get(refreshes.failures, id), now_ms),
          not rest_fresh?(Map.get(refreshes.observed, id), now_ms),
          do: id

    in_flight =
      if slots > 0 and tracker_available?(state.tracker, :hydrate_blocked_by) do
        missing
        |> Enum.take(slots)
        |> Enum.reduce(refreshes.in_flight, fn id, pending ->
          start_refresh(state.tracker, server, id, mode(state, Map.get(refreshes.failures, id), now_ms), pending)
        end)
      else
        refreshes.in_flight
      end

    %{state | blocker_refreshes: %{refreshes | in_flight: in_flight}}
  end

  @doc """
  Applies refresh evidence to the unknown blockers `request/3` saw: a fresh REST read stands as
  observed, a ticket past the fail-open bound takes its last observed set (raising one attention),
  and any other still-failing ticket names its hold age and next try.
  """
  @spec resolve(map(), map(), map(), MapSet.t(String.t())) :: {map(), map()}
  def resolve(state, native_blockers, observations, terminal_states) do
    now_ms = state.clock.()

    Enum.reduce(native_blockers, {state, native_blockers}, fn
      {id, {:unknown, _reason}}, {state, acc} ->
        {state, result} = resolve_one(state, id, observations, terminal_states, now_ms)
        {state, if(result, do: Map.put(acc, id, result), else: acc)}

      _known, acc ->
        acc
    end)
  end

  defp resolve_one(state, id, observations, terminal_states, now_ms) do
    refreshes = refreshes(state)
    failure = Map.get(refreshes.failures, id)
    observed = Map.get(refreshes.observed, id)

    cond do
      rest_fresh?(observed, now_ms) ->
        {state, {:ok, NativeBlockers.from_hydrated(observed.blocked_by, observations, terminal_states)}}

      failure && fail_open?(state, failure, now_ms) ->
        last = if observed, do: observed.blocked_by, else: []
        {alert_once(state, id, failure, now_ms), {:ok, NativeBlockers.from_hydrated(last, observations, terminal_states)}}

      failure ->
        {state, {:unknown, hold_text(failure, now_ms)}}

      true ->
        {state, nil}
    end
  end

  defp refreshes(state) do
    Map.merge(new(), state.blocker_refreshes)
  end

  defp blocked_by(%{blocked_by: list}) when is_list(list), do: list
  defp blocked_by(_issue), do: []

  defp failure(previous, state, reason, source) do
    now_ms = state.clock.()
    max_backoff_ms = state.settings.build_queue.reconcile_interval_seconds * 1_000
    previous = previous || %{attempts: 0, first_failed_ms: now_ms}
    attempts = previous.attempts + 1
    delay_ms = min(@base_backoff_ms * Integer.pow(2, min(attempts - 1, 30)), max_backoff_ms)

    previous
    |> Map.merge(%{attempts: attempts, retry_after_ms: now_ms + delay_ms})
    |> Map.put(if(source == :rest, do: :rest_error, else: :error), reason)
  end

  defp retry_ready?(nil, _now_ms), do: true
  defp retry_ready?(%{retry_after_ms: retry_after_ms}, now_ms), do: now_ms >= retry_after_ms

  defp rest_fresh?(%{source: :rest, at_ms: at_ms}, now_ms), do: now_ms - at_ms < @rest_fresh_ms
  defp rest_fresh?(_observed, _now_ms), do: false

  defp mode(state, %{attempts: attempts, first_failed_ms: first}, now_ms) do
    due? = attempts >= @rest_after_attempts or now_ms - first >= @rest_after_ms
    if due? and tracker_available?(state.tracker, :hydrate_blocked_by_rest), do: :rest, else: :native
  end

  defp mode(_state, _failure, _now_ms), do: :native

  # Both reads must have failed; a tracker with no REST read has only the one to fail.
  defp fail_open?(state, %{first_failed_ms: first} = failure, now_ms) do
    now_ms - first >= @fail_open_after_ms and
      (Map.has_key?(failure, :rest_error) or not tracker_available?(state.tracker, :hydrate_blocked_by_rest))
  end

  defp fail_open?(_state, _failure, _now_ms), do: false

  defp tracker_available?(tracker, function),
    do: tracker && Code.ensure_loaded?(tracker) && function_exported?(tracker, function, 1)

  defp start_refresh(tracker, server, id, mode, pending) do
    issue = %Aiur.Issue{id: id, identifier: id, title: "", state: "todo"}

    case Task.Supervisor.start_child(Aiur.TaskSupervisor, fn -> send_result(tracker, issue, server, id, mode) end) do
      {:ok, _pid} -> MapSet.put(pending, id)
      {:error, _reason} -> pending
    end
  end

  defp send_result(tracker, issue, server, id, mode) do
    function = if mode == :rest, do: :hydrate_blocked_by_rest, else: :hydrate_blocked_by

    result =
      try do
        case apply(tracker, function, [issue]) do
          {:ok, _issue} = success -> success
          {:error, _reason} = error -> error
          other -> {:error, {:unexpected_result, other}}
        end
      rescue
        error -> {:error, {:exception, error}}
      catch
        kind, reason -> {:error, {kind, reason}}
      end

    send(server, if(mode == :rest, do: {:native_blockers_refreshed, id, result, :rest}, else: {:native_blockers_refreshed, id, result}))
  end

  defp hold_text(failure, now_ms) do
    held = div(now_ms - failure.first_failed_ms, 60_000)
    next = max(div(failure.retry_after_ms - now_ms + 999, 1_000), 0)
    "#{brief(Map.get(failure, :rest_error) || Map.get(failure, :error))}; held #{held}m; next try in #{next}s"
  end

  defp alert_once(state, id, failure, now_ms) do
    refreshes = refreshes(state)

    if MapSet.member?(refreshes.alerted, id) do
      state
    else
      message =
        "Ticket ##{id} is dispatching without its dependencies: GitHub blocker reads failed through GraphQL and REST " <>
          "for #{div(now_ms - failure.first_failed_ms, 60_000)} minutes (read #{brief(Map.get(failure, :error))}; " <>
          "REST #{brief(Map.get(failure, :rest_error))}). Using the last observed blocker set, or none."

      emit("ticket.#{id}.agent.attention.blockers-unreadable", message, id, true)
      %{state | blocker_refreshes: %{refreshes | alerted: MapSet.put(refreshes.alerted, id)}}
    end
  end

  defp resolve_alert(id, refreshes) do
    if MapSet.member?(refreshes.alerted, id),
      do: emit("ticket.#{id}.agent.attention.blockers-unreadable.resolved", "Ticket ##{id}: its blockers are readable again.", id, false)
  end

  defp emit(topic, message, id, attention?) do
    Signal.agent_alert(topic, message,
      issue: id,
      reason: message,
      needs_attention: attention?,
      severity: if(attention?, do: "warning", else: "info"),
      central: true,
      event_source: :system
    )
  end

  defp brief(nil), do: "unavailable"
  defp brief(reason), do: String.slice(inspect(reason), 0, 120)
end
