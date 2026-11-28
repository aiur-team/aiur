defmodule Aiur.BuildQueue.NativeBlockerRefreshTest do
  use Aiur.TestSupport, async: false
  import Aiur.TestSupport, only: [receive_barrier: 1]

  alias Aiur.BuildQueue.NativeBlockerRefresh

  defmodule HydrationTracker do
    def hydrate_blocked_by(issue) do
      send(Process.whereis(__MODULE__), {:hydrate_started, self(), issue.id})

      receive do
        {:finish, result} -> result
      end
    end
  end

  test "failed hydration retries only after the per-issue exponential backoff" do
    Process.register(self(), HydrationTracker)
    clock = :atomics.new(1, [])
    :atomics.put(clock, 1, 1_000)
    state = state(clock)
    blockers = unknown(["1"])

    {first_pid, state} = start_one(state, blockers, "1")
    state = fail_hydration(first_pid, state, "1")
    assert %{attempts: 1, retry_after_ms: 2_000} = state.blocker_refreshes.failures["1"]

    for now_ms <- [1_000, 1_500, 1_999] do
      :atomics.put(clock, 1, now_ms)
      _state = NativeBlockerRefresh.request(state, blockers, self())
      refute_receive {:hydrate_started, _, "1"}, 20
    end

    :atomics.put(clock, 1, 2_000)
    {second_pid, state} = start_one(state, blockers, "1")
    state = fail_hydration(second_pid, state, "1")
    assert %{attempts: 2, retry_after_ms: 4_000} = state.blocker_refreshes.failures["1"]

    :atomics.put(clock, 1, 3_999)
    state = NativeBlockerRefresh.request(state, blockers, self())
    refute_receive {:hydrate_started, _, "1"}, 20

    :atomics.put(clock, 1, 4_000)
    {third_pid, _state} = start_one(state, blockers, "1")
    send(third_pid, {:finish, {:error, {:github, :local_hold, :test_hold}}})
  end

  test "blocking hydrations never exceed the tracker endpoint limit and queued misses start when a slot frees" do
    Process.register(self(), HydrationTracker)
    clock = :atomics.new(1, [])
    :atomics.put(clock, 1, 1_000)
    state = state(clock, 2)
    blockers = unknown(["1", "2", "3", "4", "5"])

    state = NativeBlockerRefresh.request(state, blockers, self())
    assert MapSet.size(state.blocker_refreshes.in_flight) == 2
    first = receive_started()
    second = receive_started()
    refute_receive {:hydrate_started, _, _}, 20

    {completed_pid, completed_id} = first
    send(completed_pid, {:finish, {:ok, %Aiur.Issue{id: completed_id}}})
    assert_receive {:native_blockers_refreshed, ^completed_id, {:ok, _issue}}, 1_000

    updated_blockers = Map.put(blockers, completed_id, {:ok, []})

    {:noreply, state} =
      NativeBlockerRefresh.handle_info(
        {:native_blockers_refreshed, completed_id, {:ok, %Aiur.Issue{id: completed_id}}},
        state,
        &NativeBlockerRefresh.request(&1, updated_blockers, self())
      )

    third = receive_started()
    assert MapSet.size(state.blocker_refreshes.in_flight) == 2
    refute_receive {:hydrate_started, _, _}, 20

    state =
      Enum.reduce([second, third], state, fn {pid, id}, state ->
        send(pid, {:finish, {:error, {:github, :local_hold, :test_hold}}})
        assert_receive {:native_blockers_refreshed, ^id, {:error, _}}, 1_000
        {:noreply, state} = NativeBlockerRefresh.handle_info({:native_blockers_refreshed, id, {:error, :held}}, state, fn state -> state end)
        state
      end)

    assert MapSet.size(state.blocker_refreshes.in_flight) == 0
  end

  defp state(clock, cap \\ 2) do
    %{
      tracker: HydrationTracker,
      clock: fn -> :atomics.get(clock, 1) end,
      settings: %{
        tracker: %{github: %{max_inflight_per_endpoint: cap}},
        build_queue: %{reconcile_interval_seconds: 10}
      },
      blocker_refreshes: %{in_flight: MapSet.new(), failures: %{}}
    }
  end

  defp unknown(ids), do: Map.new(ids, &{&1, {:unknown, :blockers_not_observed}})

  defp start_one(state, blockers, id) do
    state = NativeBlockerRefresh.request(state, blockers, self())
    {pid, ^id} = receive_started()
    {pid, state}
  end

  defp fail_hydration(pid, state, id) do
    send(pid, {:finish, {:error, {:github, :local_hold, :test_hold}}})
    message = receive_barrier({:native_blockers_refreshed, ^id, {:error, _reason}})

    {:noreply, state} =
      NativeBlockerRefresh.handle_info(message, state, fn state ->
        send(self(), :unexpected_reconcile)
        state
      end)

    refute_received :unexpected_reconcile
    state
  end

  defp receive_started do
    receive do
      {:hydrate_started, pid, id} -> {pid, id}
    after
      1_000 -> flunk("hydration did not start")
    end
  end
end
