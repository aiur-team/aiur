defmodule Aiur.Gateway.LivenessTest do
  use ExUnit.Case, async: true

  alias Aiur.Gateway.Liveness

  @threshold 180_000

  defp view(rows), do: {:ok, %{instances: rows}}
  defp row(id, age, extra \\ %{}), do: Map.merge(%{gateway_id: id, age_ms: age, current?: false, leader?: false}, extra)
  defp me, do: row("me", 0, %{current?: true, leader?: true})

  defp run(ages_by_tick, opts \\ []) do
    test = self()
    {:ok, agent} = Agent.start_link(fn -> ages_by_tick end)

    base = [
      threshold_ms: @threshold,
      roster_fun: fn -> Agent.get_and_update(agent, fn [h | t] -> {view([me() | h]), t} end) end,
      emit: fn topic, o -> send(test, {:emit, topic, o[:needs_attention]}) && :ok end,
      condition_state_fun: fn _ -> :unknown end
    ]

    state = %{alerted: nil, opts: Keyword.merge(base, opts)}
    Enum.reduce(ages_by_tick, state, fn _, s -> Liveness.tick(s) end)
  end

  defp emits(acc \\ []) do
    receive do
      {:emit, t, a} -> emits([{t, a} | acc])
    after
      0 -> Enum.reverse(acc)
    end
  end

  test "silent 4 minutes alerts exactly once across ticks" do
    run([[row("g1", 240_000)], [row("g1", 270_000)]])
    assert emits() == [{"system.gateway.g1.offline", true}]
  end

  test "silent 2 minutes then back raises nothing" do
    run([[row("g1", 120_000)], [row("g1", 1_000)]])
    assert emits() == []
  end

  test "back online then offline again alerts a second time, recovery is silent" do
    run([[row("g1", 240_000)], [row("g1", 1_000)], [row("g1", 240_000)]])

    assert emits() == [
             {"system.gateway.g1.offline", true},
             {"system.gateway.g1.offline.resolved", false},
             {"system.gateway.g1.offline", true}
           ]
  end

  test "a silent sibling daemon of our own gateway is not an outage" do
    run([[row("me", 240_000)]])
    assert emits() == []
  end

  test "offline_ids names silent peers for any observer, leader or not, by their freshest heartbeat" do
    {:ok, roster} = view([row("me", 0, %{current?: true}), row("g1", 240_000), row("g1", 5_000), row("g2", 240_000), row("g3", 10_000)])
    assert Liveness.offline_ids(roster, @threshold) == ["g2"]
    assert Liveness.offline_ids(:unreadable, @threshold) == []
  end

  test "freshest instance of a gateway wins" do
    run([[row("g1", 240_000), row("g1", 5_000)]])
    assert emits() == []
  end

  test "a restart during an open outage does not re-alert" do
    run([[row("g1", 240_000)]], condition_state_fun: fn "system.gateway.g1.offline" -> :firing end)
    assert emits() == []
  end

  test "a failed emit retries on the next tick" do
    {:ok, n} = Agent.start_link(fn -> 0 end)
    emit = fn t, _ -> if Agent.get_and_update(n, &{&1, &1 + 1}) == 0, do: :error, else: send(self(), {:ok, t}) && :ok end
    run([[row("g1", 240_000)], [row("g1", 240_000)]], emit: emit)
    assert Agent.get(n, & &1) == 2
  end

  test "a non-leader never alerts" do
    state = %{alerted: nil, opts: [threshold_ms: @threshold, roster_fun: fn -> view([row("me", 0, %{current?: true}), row("g1", 240_000)]) end, emit: fn _, _ -> flunk("emitted") end]}
    Liveness.tick(state)
  end

  test "direct hello debounces missed polls and alerts once per outage" do
    test = self()
    url = "http://nuc:4000/"

    instances = %{
      "nuc" => %{"url" => url, "gateway_id" => "machine-id"},
      "local" => %{"url" => "http://pc:4000", "gateway_id" => "pc"},
      "legacy" => %{"url" => "http://legacy:4000"}
    }

    opts = [
      source: :hello,
      task_supervisor: start_supervised!(Task.Supervisor),
      registry_fun: fn -> {:ok, %{instances: instances}} end,
      identity_fun: fn -> %{gateway_id: "pc"} end,
      roster_fun: fn -> flunk("store roster was read") end,
      threshold_ms: @threshold,
      condition_state_fun: fn "system.gateway.nuc.offline" -> :firing end,
      emit: fn topic, event ->
        send(test, {:alert, topic, event})
        :ok
      end
    ]

    state = %{alerted: nil, opts: opts, last_seen: %{}}
    online = {:ok, %{"gateway_id" => "machine-id"}}
    stopped = {:error, :econnrefused}
    other = {:ok, %{"gateway_id" => "other"}}

    Enum.reduce(
      [
        {-30_000, stopped, []},
        {0, online, [:resolved]},
        {120_000, stopped, []},
        {150_000, online, []},
        {330_000, stopped, []},
        {360_000, stopped, [:offline]},
        {390_000, other, []},
        {420_000, stopped, []},
        {450_000, online, [:resolved]},
        {660_000, stopped, [:offline]}
      ],
      state,
      fn {now, reply, expected}, state ->
        next = hello_tick(state, now, reply, url)
        assert_hello_event(expected)
        next
      end
    )
  end

  defp hello_tick(state, now, reply, url) do
    test = self()

    get = fn target ->
      send(test, {:polled, target})
      reply
    end

    opts = Keyword.merge(state.opts, hello_fun: get, now_fun: fn -> now end)
    next = Liveness.tick(%{state | opts: opts})
    assert_received {:polled, ^url}
    refute_received {:polled, _}
    next
  end

  defp assert_hello_event([:offline]) do
    assert_received {:alert, "system.gateway.nuc.offline", event}
    assert event[:needs_attention]
    assert event[:exchange_payload] == %{gateway_id: "machine-id", silent_ms: 210_000, source: "hello"}
    assert_hello_event([])
  end

  defp assert_hello_event([:resolved]) do
    assert_received {:alert, "system.gateway.nuc.offline.resolved", event}
    refute event[:needs_attention]
    assert_hello_event([])
  end

  defp assert_hello_event([]), do: refute_received({:alert, _, _})
end
