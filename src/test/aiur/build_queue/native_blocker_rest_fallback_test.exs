defmodule Aiur.BuildQueue.NativeBlockerRestFallbackTest do
  @moduledoc "A native blocker read that keeps failing falls back to REST, then fails open with one attention (#8829)."
  use Aiur.TestSupport, async: false
  import Aiur.TestSupport, only: [receive_barrier: 1]

  alias Aiur.AgentPubSub
  alias Aiur.BuildQueue.NativeBlockerRefresh

  defmodule Tracker do
    # `hydrate_blocked_by/1` is the GraphQL-backed read: it always times out.
    def hydrate_blocked_by(issue) do
      send(Process.whereis(__MODULE__), {:read, :native, issue.id})
      {:error, :read_timeout}
    end

    def hydrate_blocked_by_rest(issue) do
      send(Process.whereis(__MODULE__), {:read, :rest, issue.id})
      Agent.get(Process.whereis(__MODULE__.Rest), & &1).(issue)
    end
  end

  @minute 60_000

  setup do
    Process.register(self(), Tracker)
    {:ok, rest} = Agent.start_link(fn -> fn _ -> {:error, :rest_timeout} end end, name: Tracker.Rest)
    clock = :atomics.new(1, [])
    :atomics.put(clock, 1, 0)
    %{clock: clock, rest: rest}
  end

  test "three failed native reads switch to the REST read, whose blockers stand", %{clock: clock, rest: rest} do
    Agent.update(rest, fn _ ->
      fn issue -> {:ok, %{issue | blocked_by: [%{identifier: "7", state: nil}]}} end
    end)

    state = state(clock)
    blockers = %{"5" => {:unknown, :blockers_not_observed}}

    state =
      Enum.reduce(1..3, state, fn _, state ->
        tick(clock, state, blockers, :native)
      end)

    assert state.blocker_refreshes.failures["5"].attempts == 3
    :atomics.add(clock, 1, 10_000)
    state = NativeBlockerRefresh.request(state, blockers, self())
    assert_receive {:read, :rest, "5"}, 1_000
    refute_received {:read, :native, "5"}
    message = receive_barrier({:native_blockers_refreshed, "5", _result, :rest})
    {:noreply, state} = NativeBlockerRefresh.handle_info(message, state, & &1)

    {_state, resolved} = NativeBlockerRefresh.resolve(state, blockers, %{}, MapSet.new())
    assert %{"5" => {:ok, [%{number: 7, open?: true}]}} = resolved
  end

  test "both reads failing for 30 minutes raises one attention and fails open", %{clock: clock} do
    :ok = AgentPubSub.subscribe_agent("9")
    state = state(clock)
    blockers = %{"9" => {:unknown, :blockers_not_observed}}

    state = tick(clock, state, blockers, :native)
    {_state, held} = NativeBlockerRefresh.resolve(state, blockers, %{}, MapSet.new())
    assert {:unknown, text} = held["9"]
    assert text =~ "held 0m"
    assert text =~ "next try in"

    # Retry on the 15 minute mark: it reads REST and fails too.
    :atomics.put(clock, 1, 16 * @minute)
    state = tick(clock, state, blockers, :rest)

    :atomics.put(clock, 1, 29 * @minute)
    {state, still_held} = NativeBlockerRefresh.resolve(state, blockers, %{}, MapSet.new())
    assert {:unknown, _text} = still_held["9"]
    refute_receive {:alert, _}, 50

    :atomics.put(clock, 1, 31 * @minute)
    {state, open} = NativeBlockerRefresh.resolve(state, blockers, %{}, MapSet.new())
    assert %{"9" => {:ok, []}} = open
    assert_receive {:alert, %{name: "ticket.9.agent.attention.blockers-unreadable", needs_attention: true, message: message}}, 1_000
    assert message =~ "Ticket #9"

    {_state, _open} = NativeBlockerRefresh.resolve(state, blockers, %{}, MapSet.new())
    refute_receive {:alert, _}, 100
  end

  test "fail open keeps the last observed blocker set", %{clock: clock} do
    state = state(clock)
    blockers = %{"9" => {:unknown, :blockers_not_observed}}
    observed = %{blocked_by: [%{identifier: "3", state: nil}], at_ms: 0, source: :native}
    state = put_in(state.blocker_refreshes.observed, %{"9" => observed})
    state = put_in(state.blocker_refreshes.failures, %{"9" => %{attempts: 9, first_failed_ms: 0, retry_after_ms: 0, rest_error: :x}})
    :atomics.put(clock, 1, 31 * @minute)

    {_state, open} = NativeBlockerRefresh.resolve(state, blockers, %{}, MapSet.new())
    assert %{"9" => {:ok, [%{number: 3, open?: true}]}} = open
  end

  # Runs one refresh to its failure and folds the result into the state.
  defp tick(clock, state, blockers, mode) do
    :atomics.add(clock, 1, 10_000)
    state = NativeBlockerRefresh.request(state, blockers, self())
    assert_receive {:read, ^mode, id}, 1_000
    message = if mode == :rest, do: receive_barrier({:native_blockers_refreshed, ^id, {:error, _}, :rest}), else: receive_barrier({:native_blockers_refreshed, ^id, {:error, _}})
    {:noreply, state} = NativeBlockerRefresh.handle_info(message, state, & &1)
    :atomics.add(clock, 1, 20_000)
    state
  end

  defp state(clock) do
    %{
      tracker: Tracker,
      clock: fn -> :atomics.get(clock, 1) end,
      settings: %{tracker: %{github: %{max_inflight_per_endpoint: 2}}, build_queue: %{reconcile_interval_seconds: 10}},
      blocker_refreshes: NativeBlockerRefresh.new()
    }
  end
end
