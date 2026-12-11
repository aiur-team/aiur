defmodule Aiur.Gateway.CapacityInstancesTest do
  use ExUnit.Case, async: false
  alias Aiur.Gateway.Capacity

  defp broker(id, clock) do
    start_supervised!(%{id: id, start: {Capacity, :start_link, [[name: nil, private_table: true, projects: %{}, ceiling: 1, clock: clock]]}})
  end

  test "independent brokers share slots using their own service and weights" do
    clock = :atomics.new(1, signed: true)
    a = broker(:a, fn -> :atomics.get(clock, 1) end)
    b = broker(:b, fn -> :atomics.get(clock, 1) end)

    for server <- [a, b] do
      :ok = Capacity.configure(server, 1, %{"one" => 0, "two" => 1})
      :ok = Capacity.report_to(server, "one", 1, 1, true, 120_000)
      :ok = Capacity.report_to(server, "two", 1, 1, true, 120_000)
    end

    assert :ok = Capacity.acquire_from(a, "one", 1)
    :atomics.put(clock, 1, 100)
    :ok = Capacity.sync_to(a, "one", [])
    assert {:error, :yielded} = Capacity.acquire_from(a, "one", 2)
    assert :ok = Capacity.acquire_from(a, "two", 3)
    assert :ok = Capacity.acquire_from(b, "one", 4)
  end

  test "removing a group stops its demand but preserves its running holder" do
    server = broker(:broker, fn -> 0 end)
    :ok = Capacity.configure(server, 4, %{"one" => 0, "two" => 1})
    :ok = Capacity.report_to(server, "one", 2, 1, true, 120_000)
    :ok = Capacity.report_to(server, "two", 4, 1, true, 120_000)
    assert :ok = Capacity.acquire_from(server, "one", 1)
    :ok = Capacity.configure(server, 4, %{"two" => 1})
    assert :ok = Capacity.acquire_from(server, "two", 2)
    assert :ok = Capacity.acquire_from(server, "two", 3)
    assert :ok = Capacity.acquire_from(server, "two", 4)
    assert {:error, :machine_full} = Capacity.acquire_from(server, "two", 5)
  end
end
