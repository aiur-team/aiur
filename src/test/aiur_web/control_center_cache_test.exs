defmodule AiurWeb.ControlCenterCacheTest do
  use ExUnit.Case, async: true

  alias AiurWeb.ControlCenterCache

  test "coalesces concurrent cold and expired dashboard payload reads" do
    cache = start_supervised!({ControlCenterCache, name: Module.concat(__MODULE__, :SharedCache)})
    counter = :counters.new(1, [])
    test_process = self()

    loader = fn ->
      :counters.add(counter, 1, 1)
      send(test_process, {:cache_loader_started, self()})

      receive do
        :release_cache_loader -> :ok
      end

      %{generation: :counters.get(counter, 1)}
    end

    tasks =
      1..12
      |> Enum.map(fn _index ->
        Task.async(fn -> ControlCenterCache.fetch(cache, :dashboard, 60_000, loader) end)
      end)

    assert_receive {:cache_loader_started, loader_pid}, 500
    send(loader_pid, :release_cache_loader)
    results = Task.await_many(tasks)

    assert Enum.uniq(results) == [%{generation: 1}]
    assert :counters.get(counter, 1) == 1

    :sys.replace_state(cache, fn entries ->
      update_in(entries, [:entries, :dashboard, :loaded_at_ms], &(&1 - 60_001))
    end)

    expired_tasks =
      1..12
      |> Enum.map(fn _index ->
        Task.async(fn -> ControlCenterCache.fetch(cache, :dashboard, 60_000, loader) end)
      end)

    assert_receive {:cache_loader_started, loader_pid}, 500
    # The rebuild is still blocked, so every expired read gets the last built payload from one shared rebuild.
    assert Enum.all?(Task.await_many(expired_tasks, 1_000), &match?(%{generation: 1, stale: true, stale_age_ms: age} when age > 60_000, &1))
    assert :counters.get(counter, 1) == 2
    release_and_await(cache, loader_pid, :release_cache_loader)
    assert ControlCenterCache.fetch(cache, :dashboard, 60_000, loader) == %{generation: 2}
    assert :counters.get(counter, 1) == 2
  end

  test "an expired read returns the last payload, marked stale with its age, within 100 ms while its rebuild is blocked" do
    now = :counters.new(1, [])
    :counters.put(now, 1, 1_000)
    cache = start_supervised!({ControlCenterCache, name: nil, clock: fn -> :counters.get(now, 1) end})
    assert ControlCenterCache.fetch(cache, :now, 60_000, fn -> %{generation: 1} end) == %{generation: 1}
    :counters.put(now, 1, 61_500)
    parent = self()

    blocked = fn ->
      send(parent, {:rebuild_started, self()})

      receive do
        :release -> %{generation: 2}
      end
    end

    started = System.monotonic_time(:millisecond)
    assert ControlCenterCache.fetch(cache, :now, 60_000, blocked) == %{generation: 1, stale: true, stale_age_ms: 60_500}
    assert System.monotonic_time(:millisecond) - started < 100
    assert_receive {:rebuild_started, rebuild_pid}, 500
    release_and_await(cache, rebuild_pid, :release)
    assert ControlCenterCache.fetch(cache, :now, 60_000, blocked) == %{generation: 2}
  end

  test "a cold opt-in read returns a typed not_built within 100 ms while the first build is blocked" do
    cache = start_supervised!({ControlCenterCache, name: nil})
    parent = self()

    blocked = fn ->
      send(parent, {:build_started, self()})

      receive do
        :release -> %{generation: 1}
      end
    end

    started = System.monotonic_time(:millisecond)
    assert ControlCenterCache.fetch(cache, :now, 60_000, blocked, cold: :not_built) == %{stale: true, error: {:cache_unavailable, :not_built}}
    assert System.monotonic_time(:millisecond) - started < 100
    assert_receive {:build_started, build_pid}, 500
    # A caller that did not opt in still waits for the shared build.
    waiting = Task.async(fn -> ControlCenterCache.fetch(cache, :now, 60_000, blocked) end)
    refute Task.yield(waiting, 150)
    send(build_pid, :release)
    assert Task.await(waiting) == %{generation: 1}
  end

  # A task sends its result before it exits, so after :DOWN a sync call means the cache has stored it.
  defp release_and_await(cache, loader_pid, release) do
    ref = Process.monitor(loader_pid)
    send(loader_pid, release)
    assert_receive {:DOWN, ^ref, :process, _pid, _reason}, 1_000
    :sys.get_state(cache)
  end

  test "an unobserved fleet view is startup-pending only until the deadline" do
    clock = :atomics.new(1, [])
    boot = :atomics.new(1, [])
    :atomics.put(clock, 1, 0)
    :atomics.put(boot, 1, 0)

    cache =
      start_supervised!({ControlCenterCache, name: nil, clock: fn -> :atomics.get(clock, 1) end, boot_elapsed_ms: fn -> :atomics.get(boot, 1) end, startup_observation_timeout_ms: 100})

    payload = %{provider_health: %{fleet: :unavailable}, fleet: %{error: %{code: "snapshot_timeout"}}, units: %{status: :stale}}

    assert %{fleet_startup_pending?: true} = ControlCenterCache.fetch(cache, :fleet, 10_000, fn -> payload end)
    :atomics.put(clock, 1, 100_000)
    assert %{fleet_startup_pending?: true} = ControlCenterCache.fetch(cache, :fleet, 10_000, fn -> flunk("fresh cached payload expected") end)
    :atomics.put(boot, 1, 100)
    assert %{fleet_startup_timed_out?: true} = ControlCenterCache.fetch(cache, :fleet, 10_000, fn -> flunk("fresh cached payload expected") end)
  end

  test "future regression guard: a fleet view observed since startup keeps a later outage unavailable" do
    clock = :atomics.new(1, [])
    :atomics.put(clock, 1, 0)
    cache = start_supervised!({ControlCenterCache, name: nil, clock: fn -> :atomics.get(clock, 1) end, startup_observation_timeout_ms: 100})
    healthy = %{provider_health: %{fleet: :ok}, fleet: %{}, units: %{status: :ready}}
    failed = %{provider_health: %{fleet: :unavailable}, fleet: %{error: %{code: "snapshot_timeout"}}, units: %{status: :stale}}

    assert %{provider_health: %{fleet: :ok}} = ControlCenterCache.fetch(cache, :fleet, 0, fn -> healthy end)
    :atomics.put(clock, 1, 101)
    refute Map.has_key?(ControlCenterCache.fetch(cache, :fleet, 0, fn -> failed end), :fleet_startup_pending?)
    refute Map.has_key?(ControlCenterCache.fetch(cache, :fleet, 10_000, fn -> flunk("fresh cached payload expected") end), :fleet_startup_timed_out?)
  end

  test "coalesces a provider event across viewers and refreshes the ordinary TTL entry" do
    cache = start_supervised!({ControlCenterCache, name: nil})
    counter = :counters.new(1, [])

    loader = fn ->
      :counters.add(counter, 1, 1)
      %{generation: :counters.get(counter, 1)}
    end

    initial = ControlCenterCache.fetch(cache, :dashboard, 400, loader)

    results =
      1..2
      |> Enum.map(fn _viewer ->
        Task.async(fn -> ControlCenterCache.fetch_event(cache, :dashboard, {:membership, 2}, loader) end)
      end)
      |> Enum.map(&Task.await/1)

    assert initial == %{generation: 1}
    assert results == [%{generation: 2}, %{generation: 2}]
    assert :counters.get(counter, 1) == 2
    assert ControlCenterCache.fetch(cache, :dashboard, 400, loader) == %{generation: 2}
    assert :counters.get(counter, 1) == 2
  end

  test "a slow miss does not block a hit on another key" do
    cache = start_supervised!({ControlCenterCache, name: nil})
    assert ControlCenterCache.fetch(cache, :fast, 60_000, fn -> %{value: :fast} end) == %{value: :fast}
    parent = self()

    slow =
      Task.async(fn ->
        ControlCenterCache.fetch(cache, :slow, 60_000, fn ->
          send(parent, {:slow_started, self()})

          receive do
            :release -> %{value: :slow}
          end
        end)
      end)

    assert_receive {:slow_started, loader_pid}, 500
    hit = Task.async(fn -> ControlCenterCache.fetch(cache, :fast, 60_000, fn -> flunk("cached hit reloaded") end) end)
    assert Task.yield(hit, 100) == {:ok, %{value: :fast}}
    send(loader_pid, :release)
    assert Task.await(slow) == %{value: :slow}
  end

  test "same-key callers join an in-flight load" do
    cache = start_supervised!({ControlCenterCache, name: nil})
    parent = self()

    loader = fn ->
      send(parent, {:started, self()})

      receive do
        :release -> %{value: :shared}
      end
    end

    first = Task.async(fn -> ControlCenterCache.fetch(cache, :key, 60_000, loader) end)
    assert_receive {:started, loader_pid}, 500
    second = Task.async(fn -> ControlCenterCache.fetch(cache, :key, 60_000, loader) end)
    # A barrier on the second caller proves its request reached the cache before release.
    assert Task.yield(second, 50) == nil
    assert length(:sys.get_state(cache).loads.key.waiters) == 2
    send(loader_pid, :release)
    assert Task.await_many([first, second]) == [%{value: :shared}, %{value: :shared}]
    refute_received {:started, _pid}
  end

  @tag timeout: 10_000
  test "loader deadlines return stale or unavailable maps without a second load" do
    cache = start_supervised!({ControlCenterCache, name: nil})
    assert ControlCenterCache.fetch(cache, :warm, 0, fn -> %{generation: 1} end) == %{generation: 1}
    counter = :counters.new(1, [])
    parent = self()

    loader = fn ->
      :counters.add(counter, 1, 1)
      send(parent, {:waiting, self()})
      Process.sleep(10_000)
      %{generation: 2}
    end

    started = System.monotonic_time(:millisecond)
    warm = Task.async(fn -> ControlCenterCache.fetch(cache, :warm, 0, loader) end)
    cold = Task.async(fn -> ControlCenterCache.fetch_event(cache, :cold, :event, loader) end)
    assert_receive {:waiting, pid_a}, 500
    assert_receive {:waiting, pid_b}, 500
    # The retained payload carries its real age so a surface can render it (#3937).
    assert %{generation: 1, stale: true, stale_age_ms: age_ms} = Task.await(warm, 5_100)
    assert age_ms in 3_900..5_000
    assert Task.await(cold, 5_100) == %{stale: true, error: {:cache_unavailable, :timeout}}
    assert System.monotonic_time(:millisecond) - started < 5_000
    assert :counters.get(counter, 1) == 2
    refute Process.alive?(pid_a)
    refute Process.alive?(pid_b)
    assert ControlCenterCache.fetch(cache, :warm, 0, fn -> %{generation: 3} end) == %{generation: 3}
  end

  test "loader crashes reply to callers and allow retry" do
    cache = start_supervised!({ControlCenterCache, name: nil})

    assert ControlCenterCache.fetch(cache, :key, 0, fn -> exit(:broken_loader) end) ==
             %{stale: true, error: {:cache_unavailable, :broken_loader}}

    assert Process.alive?(cache)
    assert ControlCenterCache.fetch(cache, :key, 0, fn -> %{value: :recovered} end) == %{value: :recovered}
  end

  test "event and forced reloads read after invalidation and cannot be overwritten by an older load" do
    for mode <- [:event, :fresh] do
      cache = start_supervised!({ControlCenterCache, name: nil}, id: {ControlCenterCache, mode})
      value = :atomics.new(1, [])
      :atomics.put(value, 1, 1)
      parent = self()

      loader = fn ->
        version = :atomics.get(value, 1)
        send(parent, {:version_read, version, self()})

        receive do
          :release -> %{version: version}
        after
          5_000 -> %{version: version}
        end
      end

      old = Task.async(fn -> ControlCenterCache.fetch(cache, :key, 60_000, loader) end)
      assert_receive {:version_read, 1, old_loader}, 500
      :atomics.put(value, 1, 2)

      reload =
        Task.async(fn ->
          case mode do
            :event -> ControlCenterCache.fetch_event(cache, :key, {:decision_changed, "d", 2}, loader)
            :fresh -> ControlCenterCache.fetch(cache, :key, 0, loader)
          end
        end)

      assert_receive {:version_read, 2, new_loader}, 500
      send(new_loader, :release)
      assert Task.await(reload) == %{version: 2}
      send(old_loader, :release)
      assert Task.await(old) == %{version: 1}
      assert ControlCenterCache.fetch(cache, :key, 60_000, fn -> flunk("new payload was not cached") end) == %{version: 2}
    end
  end
end
