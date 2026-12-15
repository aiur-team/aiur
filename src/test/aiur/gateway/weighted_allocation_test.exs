defmodule Aiur.Gateway.WeightedAllocationTest do
  use ExUnit.Case, async: true
  alias Aiur.Gateway.Allocation

  @a {"a", :none}
  @b {"b", :none}
  @order [@a, @b]
  @both %{@a => %{ready: 20, promoted: 0}, @b => %{ready: 20, promoted: 0}}

  test "allocates equal and unequal project shares" do
    assert Allocation.allocate(10, @both, @order, %{}, %{}, %{}, %{}) == %{@a => 5, @b => 5}
    assert Allocation.allocate(10, @both, @order, %{}, %{}, %{"a" => 7, "b" => 3}, %{}) == %{@a => 7, @b => 3}
  end

  test "unused shares flow to ready work and running work is not preempted" do
    demands = Map.put(@both, @a, %{ready: 1, promoted: 0})
    assert Allocation.allocate(6, demands, @order, %{}, %{}, %{}, %{}) == %{@a => 1, @b => 5}
    assert Allocation.allocate(4, @both, @order, %{}, %{@a => 3}, %{}, %{}) == %{@b => 1}
  end

  test "service breaks one-slot ties according to weight" do
    weights = %{"a" => 2, "b" => 1}
    assert Allocation.allocate(1, @both, @order, %{}, %{}, weights, %{"a" => 200, "b" => 0}) == %{@b => 1}
    assert Allocation.allocate(1, @both, @order, %{}, %{}, weights, %{"a" => 100, "b" => 100}) == %{@a => 1}
  end

  test "service corrects rounding when two slots cannot represent a seven-to-three share" do
    weights = %{"a" => 7, "b" => 3}
    assert Allocation.allocate(2, @both, @order, %{}, %{@a => 1}, weights, %{"a" => 60, "b" => 40}) == %{@a => 1}
    assert Allocation.allocate(2, @both, @order, %{}, %{@a => 1}, weights, %{"a" => 100, "b" => 40}) == %{@b => 1}
  end

  test "a small service difference does not give all free slots to one project" do
    assert Allocation.allocate(10, @both, @order, %{}, %{}, %{}, %{"a" => 99, "b" => 100}) == %{@a => 5, @b => 5}
  end

  test "repeated completions approach an unequal share with two slots" do
    weights = %{"a" => 7, "b" => 3}

    {_running, service} =
      Enum.reduce(1..200, {%{@a => 1, @b => 1}, %{"a" => 0, "b" => 0}}, fn tick, {running, service} ->
        service = Map.new([@a, @b], fn {p, _} = group -> {p, service[p] + Map.get(running, group, 0)} end)
        finished = if rem(tick, 2) == 0 and Map.get(running, @b, 0) > 0, do: @b, else: if(Map.get(running, @a, 0) > 0, do: @a, else: @b)
        running = Map.update!(running, finished, &(&1 - 1))
        grants = Allocation.allocate(2, @both, @order, %{}, running, weights, service)
        {Map.merge(running, grants, fn _group, held, granted -> held + granted end), service}
      end)

    assert service["a"] in 270..290
    assert service["a"] + service["b"] == 400
  end

  test "hard limits and promoted work remain binding" do
    assert Allocation.allocate(6, @both, @order, %{"a" => 1}, %{}, %{}, %{}) == %{@a => 1, @b => 5}
    promoted = put_in(@both[@b].promoted, 1)
    assert Allocation.allocate(1, promoted, @order, %{}, %{}, %{}, %{}) == %{@b => 1}
  end

  test "promotion can exceed a project's share without exceeding its hard limit" do
    promoted = put_in(@both[@a].promoted, 1)
    assert Allocation.allocate(4, promoted, @order, %{}, %{@a => 2}, %{}, %{}) == %{@a => 1, @b => 1}
  end

  test "inactive running projects reduce the capacity shared by ready projects" do
    running = %{{"c", :none} => 4}
    assert Allocation.allocate(10, @both, @order, %{}, running, %{}, %{"a" => 0, "b" => 1}) == %{@a => 3, @b => 3}
  end

  test "equal service uses weighted occupancy to assign the last slot" do
    running = %{@a => 2, @b => 1}
    assert Allocation.allocate(4, @both, @order, %{}, running, %{"a" => 7, "b" => 3}, %{}) == %{@a => 1}
  end

  test "features use project share together and follow their own order" do
    first = {"a", "first"}
    second = {"a", "second"}
    demands = %{first => %{ready: 3, promoted: 0}, second => %{ready: 3, promoted: 0}, @b => %{ready: 9, promoted: 0}}

    assert Allocation.allocate(6, demands, [first, second, @b], %{first => 2}, %{}, %{}, %{}) == %{first => 2, second => 1, @b => 3}
  end

  test "weighted allocation respects demand and limits without leaving usable slots idle" do
    :rand.seed(:exsss, {80, 50, 2})
    groups = [{"a", "first"}, {"a", "second"}, @b]
    count = fn counts, project -> for({{^project, _}, n} <- counts, reduce: 0, do: (sum -> sum + n)) end

    for _ <- 1..1_000 do
      demands =
        Map.new(groups, fn group ->
          ready = Enum.random(0..4)
          {group, %{ready: ready, promoted: Enum.random(0..ready)}}
        end)

      running = Map.new(groups, &{&1, Enum.random(0..2)})
      limits = Map.new(Enum.take_random(["a", "b"] ++ groups, 3), &{&1, Enum.random(0..4)})
      capacity = Enum.random(0..12)
      free = max(capacity - Enum.sum(Map.values(running)), 0)
      grants = Allocation.allocate(capacity, demands, groups, limits, running, %{"a" => 7, "b" => 3}, %{"a" => 3, "b" => 4})

      assert Enum.sum(Map.values(grants)) <= free

      for {group, grant} <- grants do
        assert grant <= demands[group].ready
      end

      for {key, limit} <- limits do
        {before, added} = if is_tuple(key), do: {running[key], Map.get(grants, key, 0)}, else: {count.(running, key), count.(grants, key)}
        assert before + added <= max(before, limit)
      end

      for {project, _} = group <- groups, Enum.sum(Map.values(grants)) < free, demands[group].ready > Map.get(grants, group, 0) do
        group_full = Map.has_key?(limits, group) and running[group] + Map.get(grants, group, 0) >= limits[group]
        project_full = Map.has_key?(limits, project) and count.(running, project) + count.(grants, project) >= limits[project]
        assert group_full or project_full
      end
    end
  end
end
