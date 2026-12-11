defmodule Aiur.Gateway.CapacityShareTest do
  use ExUnit.Case, async: false
  alias Aiur.Gateway.Capacity

  test "slot time rotates grants toward a seven-to-three share" do
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, ceiling: 2, projects: %{"a" => nil, "b" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("a", 10, [], 7)
    Capacity.report_demand("b", 10, [], 3)
    assert :ok = Capacity.acquire("a", 1)
    assert :ok = Capacity.acquire("b", 2)

    :atomics.put(clock, 1, 100)
    Capacity.sync("b", [])
    assert :ok = Capacity.acquire("a", 3)

    :atomics.put(clock, 1, 200)
    Capacity.sync("a", [1])
    assert :ok = Capacity.acquire("b", 4)
  end

  test "a newly ready project does not retain credit for another project's idle time" do
    clock = :atomics.new(1, signed: true)
    priorities = %{"a" => 1, "b" => 0}
    start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil}, priorities: priorities, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("a", 10)
    assert :ok = Capacity.acquire("a", 1)

    :atomics.put(clock, 1, 1_000)
    Capacity.report_demand("b", 10)
    Capacity.sync("a", [])
    assert :ok = Capacity.acquire("b", 2)

    :atomics.put(clock, 1, 1_001)
    Capacity.sync("b", [])
    assert :ok = Capacity.acquire("a", 3)
  end

  test "a full project with ready backlog retains its service when a slot frees" do
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("a", 1)
    Capacity.report_demand("b", 1)
    assert :ok = Capacity.acquire("a", 1)
    :atomics.put(clock, 1, 100)
    Capacity.report_demand("a", 0, [], 1, true)
    Capacity.sync("a", [])
    Capacity.report_demand("a", 1)
    assert {:error, :yielded} = Capacity.acquire("a", 2)
    assert :ok = Capacity.acquire("b", 3)
  end

  test "a report after demand expiry does not restore stale service credit" do
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("b", 1)
    assert :ok = Capacity.acquire("b", 1)
    Capacity.report_demand("a", 1)
    :atomics.put(clock, 1, 120_000)
    Capacity.report_demand("b", 1)
    :atomics.put(clock, 1, 120_001)
    Capacity.report_demand("a", 1)
    Capacity.sync("b", [])
    assert :ok = Capacity.acquire("a", 2)
    :atomics.put(clock, 1, 120_101)
    Capacity.sync("a", [])
    assert :ok = Capacity.acquire("b", 3)
  end

  test "future regression guard: unknown projects cannot reserve capacity in the broker" do
    start_supervised!({Capacity, ceiling: 2, projects: %{"a" => nil}, clock: fn -> 0 end})
    Capacity.report_demand("a", 10)
    Capacity.report_demand("unknown", 10)
    assert :ok = Capacity.acquire("a", 1)
    assert :ok = Capacity.acquire("a", 2)
  end

  test "a serial dependency cannot erase the running project's service debt" do
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("a", 1)
    Capacity.report_demand("b", 1)
    assert :ok = Capacity.acquire("a", 1)
    Capacity.report_demand("a", 0)
    :atomics.put(clock, 1, 100)
    Capacity.sync("a", [])
    Capacity.report_demand("a", 1)
    assert {:error, :yielded} = Capacity.acquire("a", 2)
    assert :ok = Capacity.acquire("b", 3)
  end

  test "changing a weight preserves already consumed normalized service" do
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("a", 1)
    Capacity.report_demand("b", 1)
    assert :ok = Capacity.acquire("a", 1)
    :atomics.put(clock, 1, 100)
    Capacity.sync("a", [])
    assert :ok = Capacity.acquire("b", 2)
    :atomics.put(clock, 1, 175)
    Capacity.sync("b", [])
    Capacity.report_demand("a", 1, [], 2)
    assert {:error, :yielded} = Capacity.acquire("a", 3)
    assert :ok = Capacity.acquire("b", 4)
  end

  test "a clock moving backward does not erase consumed service" do
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("a", 1)
    Capacity.report_demand("b", 1)
    assert :ok = Capacity.acquire("a", 1)
    :atomics.put(clock, 1, 100)
    Capacity.report_demand("a", 1)
    :atomics.put(clock, 1, 0)
    Capacity.sync("a", [])
    assert {:error, :yielded} = Capacity.acquire("a", 2)
    assert :ok = Capacity.acquire("b", 3)
  end

  test "a crashed holder is charged before its slot is released" do
    clock = :atomics.new(1, signed: true)
    broker = start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("a", 1)
    Capacity.report_demand("b", 1)
    parent = self()

    holder =
      start_supervised!(
        {Task,
         fn ->
           send(parent, {:acquired, Capacity.acquire("a", 1)})
           receive do: (:stop -> :ok)
         end},
        restart: :temporary
      )

    assert_receive {:acquired, :ok}, 1_000
    :erlang.trace(broker, true, [:receive])
    :atomics.put(clock, 1, 100)
    Process.exit(holder, :kill)
    assert_receive {:trace, ^broker, :receive, {:DOWN, _, :process, ^holder, :killed}}, 1_000
    :erlang.trace(broker, false, [:receive])
    assert {:error, :yielded} = Capacity.acquire("a", 2)
    assert :ok = Capacity.acquire("b", 3)
  end

  test "future regression guard: a new cohort does not inherit earlier service" do
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil, "c" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("a", 1)
    Capacity.report_demand("b", 1)
    assert :ok = Capacity.acquire("a", 1)
    :atomics.put(clock, 1, 10_000)
    Capacity.report_demand("a", 0)
    Capacity.report_demand("b", 0)
    Capacity.sync("a", [])
    Capacity.report_demand("c", 1)
    Capacity.report_demand("a", 1)
    assert :ok = Capacity.acquire("a", 2)
  end

  test "capped backlogs keep the cohort's service epoch" do
    clock = :atomics.new(1, signed: true)
    priorities = %{"a" => 1, "b" => 0}
    start_supervised!({Capacity, ceiling: 2, projects: %{"a" => nil, "b" => nil}, priorities: priorities, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("a", 1, [], 7)
    Capacity.report_demand("b", 1, [], 3)
    assert :ok = Capacity.acquire("b", 1)
    :atomics.put(clock, 1, 75)
    assert :ok = Capacity.acquire("a", 2)
    :atomics.put(clock, 1, 100)
    Capacity.report_demand("a", 0, [], 7, true)
    Capacity.report_demand("b", 0, [], 3, true)
    Capacity.sync("b", [])
    Capacity.report_demand("a", 1, [], 7)
    Capacity.report_demand("b", 1, [], 3)
    assert :ok = Capacity.acquire("a", 3)
  end

  test "a project added after broker startup is registered from machine settings" do
    entries = start_supervised!({Agent, fn -> [] end})
    settings = fn -> {:ok, %{projects: Agent.get(entries, & &1)}} end
    start_supervised!({Capacity, ceiling: 2, projects: %{"a" => nil}, settings_fn: settings, clock: fn -> 0 end})
    Capacity.report_demand("a", 10)
    assert :ok = Capacity.acquire("a", 1)
    Agent.update(entries, fn _ -> [%{repo: "B", max_agents: nil, priority: nil}] end)
    Capacity.report_demand("b", 10)
    assert {:error, :yielded} = Capacity.acquire("a", 2)
    assert :ok = Capacity.acquire("b", 3)
    assert %{held: 2} = Capacity.snapshot()
  end

  test "freshness matching the poll cadence retains service across the default poll boundary" do
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("a", 1, [], 1, true, 240_000)
    Capacity.report_demand("b", 1, [], 1, true, 240_000)
    assert :ok = Capacity.acquire("a", 1)
    :atomics.put(clock, 1, 120_001)
    Capacity.sync("a", [])
    Capacity.report_demand("a", 1, [], 1, true, 240_000)
    Capacity.report_demand("b", 1, [], 1, true, 240_000)
    assert {:error, :yielded} = Capacity.acquire("a", 2)
    assert :ok = Capacity.acquire("b", 3)
  end

  test "a re-added project picks up its changed hard maximum" do
    entries = start_supervised!({Agent, fn -> [%{repo: "b", max_agents: nil, priority: nil}] end})
    settings = fn -> {:ok, %{projects: Agent.get(entries, & &1)}} end
    start_supervised!({Capacity, ceiling: 3, projects: %{}, settings_fn: settings, clock: fn -> 0 end})
    Capacity.report_demand("b", 10)
    assert :ok = Capacity.acquire("b", 1)
    Capacity.sync("b", [])
    Agent.update(entries, fn _ -> [] end)
    Capacity.report_demand("b", 0)
    Agent.update(entries, fn _ -> [%{repo: "b", max_agents: 1, priority: nil}] end)
    Capacity.report_demand("b", 10)
    assert :ok = Capacity.acquire("b", 2)
    assert {:error, :project_full} = Capacity.acquire("b", 3)
  end

  test "forgetting stopped-project demand releases its share without dropping holders" do
    start_supervised!({Capacity, ceiling: 4, projects: %{"a" => nil, "b" => nil}, clock: fn -> 0 end})
    Capacity.report_demand("a", 10)
    Capacity.report_demand("b", 10)
    assert :ok = Capacity.acquire("a", 1)
    assert :ok = Capacity.acquire("b", 2)
    assert :ok = Capacity.acquire("b", 3)
    assert {:error, :yielded} = Capacity.acquire("b", 4)
    Capacity.forget_demand("a")
    assert %{held: 3} = Capacity.snapshot()
    assert :ok = Capacity.acquire("b", 4)
  end

  test "stopped-project demand cannot hold an empty slot" do
    start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil}, clock: fn -> 0 end})
    Capacity.report_demand("a", 1)
    Capacity.report_demand("b", 1)
    assert {:error, :yielded} = Capacity.acquire("b", 1)
    Capacity.forget_demand("a")
    assert :ok = Capacity.acquire("b", 1)
  end

  test "stale demand cannot reserve an idle slot" do
    clock = :atomics.new(1, signed: true)
    start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil}, clock: fn -> :atomics.get(clock, 1) end})
    Capacity.report_demand("a", 1, [], 1, true, 100)
    :atomics.put(clock, 1, 101)
    Capacity.report_demand("b", 1, [], 1, true, 100)
    assert :ok = Capacity.acquire("b", 1)
  end

  test "a crashed project cannot leave demand reserving an empty slot" do
    broker = start_supervised!({Capacity, ceiling: 1, projects: %{"a" => nil, "b" => nil}, clock: fn -> 0 end})
    parent = self()

    holder =
      start_supervised!(
        {Task,
         fn ->
           Capacity.sync("a", [])
           send(parent, :synced)
           receive do: (:stop -> :ok)
         end},
        restart: :temporary
      )

    assert_receive :synced, 1_000
    Capacity.report_demand("a", 1)
    Capacity.report_demand("b", 1)
    :erlang.trace(broker, true, [:receive])
    Process.exit(holder, :kill)
    assert_receive {:trace, ^broker, :receive, {:DOWN, _, :process, ^holder, :killed}}, 1_000
    :erlang.trace(broker, false, [:receive])
    assert :ok = Capacity.acquire("b", 1)
  end
end
