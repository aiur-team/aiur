defmodule Aiur.Opencode.ActiveTurnsTest do
  use ExUnit.Case, async: false

  alias Aiur.Opencode.ActiveTurns

  setup do
    # Application starts the GenServer; ensure a fresh-looking table by
    # using unique identifiers per test rather than truncating shared state.
    #
    # ActiveTurns starts early in the `:rest_for_one` tree, but an earlier
    # child's restart still restarts it. The supervisor call inside
    # `ensure_runtime_children_running/0` returns only after a restart that is
    # already in progress is complete.
    assert Aiur.TestSupport.ensure_runtime_children_running() == :ok
    assert is_pid(Process.whereis(ActiveTurns)), "Aiur.Opencode.ActiveTurns is not running"
    :ok
  end

  @tag :tmp_dir
  test "closing a turn leaves the same turn in another project active", %{tmp_dir: root} do
    a = Aiur.TwoProjectsCase.project("O/A", root)
    b = Aiur.TwoProjectsCase.project("O/B", root)
    id = "project-turn-#{System.unique_integer([:positive])}"

    Aiur.Project.Context.with_project(a, fn ->
      assert :ok = ActiveTurns.put(id, "t1")
      assert {:ok, nil} = ActiveTurns.register_subscriber(id, "t1", self())
    end)

    Aiur.Project.Context.with_project(b, fn ->
      assert ActiveTurns.lookup(id, "t1") == :not_found
      assert :ok = ActiveTurns.put(id, "t1")
      assert {:ok, nil} = ActiveTurns.register_subscriber(id, "t1", self())
    end)

    Aiur.Project.Context.with_project(a, fn ->
      assert ActiveTurns.active_turn_ids(id) == ["t1"]
      assert :ok = ActiveTurns.mark_closed(id, "t1", :done)
      assert ActiveTurns.lookup(id, "t1") == {:closed, :done}
    end)

    Aiur.Project.Context.with_project(b, fn ->
      assert ActiveTurns.active_turn_ids(id) == ["t1"]
      assert ActiveTurns.lookup(id, "t1") == :active
    end)

    assert ActiveTurns.lookup(id, "t1") == :not_found
  end

  describe "lookup/2" do
    test "concurrent put/2 calls share the GenServer-owned table" do
      id = "concurrent-#{System.unique_integer()}"

      results =
        1..64
        |> Task.async_stream(fn n -> ActiveTurns.put(id, "t-#{n}") end,
          max_concurrency: 64,
          timeout: 5_000
        )
        |> Enum.to_list()

      assert Enum.all?(results, &(&1 == {:ok, :ok}))
      assert MapSet.new(ActiveTurns.active_turn_ids(id)) == MapSet.new(Enum.map(1..64, &"t-#{&1}"))
    end

    test "table survives after a caller that writes an entry exits" do
      id = "owner-#{System.unique_integer()}"
      turn = "t-owner"
      assert :ok = Task.async(fn -> ActiveTurns.put(id, turn) end) |> Task.await()

      assert Process.whereis(ActiveTurns) == :ets.info(ActiveTurns, :owner)
      assert ActiveTurns.lookup(id, turn) == :active
    end

    test "returns :not_found for unregistered ids" do
      assert ActiveTurns.lookup("test-#{System.unique_integer()}", "tDEAD") == :not_found
    end

    test "returns :active after put/2" do
      id = "test-#{System.unique_integer()}"
      turn = "t-#{System.unique_integer()}"
      :ok = ActiveTurns.put(id, turn)

      assert ActiveTurns.lookup(id, turn) == :active
    end

    test "returns {:closed, reason} after mark_closed/3" do
      id = "test-#{System.unique_integer()}"
      turn = "t-#{System.unique_integer()}"
      :ok = ActiveTurns.put(id, turn)
      :ok = ActiveTurns.mark_closed(id, turn, :done)

      assert ActiveTurns.lookup(id, turn) == {:closed, :done}
    end

    test "mark_closed/3 preserves the reason verbatim" do
      id = "test-#{System.unique_integer()}"
      turn = "t-#{System.unique_integer()}"
      :ok = ActiveTurns.put(id, turn)
      :ok = ActiveTurns.mark_closed(id, turn, {:failed, :timeout})

      assert ActiveTurns.lookup(id, turn) == {:closed, {:failed, :timeout}}
    end

    test "entries for distinct (identifier, turn) pairs are independent" do
      id_a = "a-#{System.unique_integer()}"
      id_b = "b-#{System.unique_integer()}"
      turn = "t-shared"

      :ok = ActiveTurns.put(id_a, turn)
      assert ActiveTurns.lookup(id_a, turn) == :active
      assert ActiveTurns.lookup(id_b, turn) == :not_found
    end
  end

  describe "cleanup" do
    test "cleanup handle_info deletes the entry" do
      id = "test-#{System.unique_integer()}"
      turn = "t-#{System.unique_integer()}"
      :ok = ActiveTurns.put(id, turn)

      # Drive the handle_info path directly without waiting the 60 s timer.
      pid = Process.whereis(ActiveTurns)
      assert is_pid(pid)
      send(pid, {:cleanup, {id, turn}})
      # Round-trip a synchronous call to flush the mailbox so :cleanup ran.
      _ = :sys.get_state(pid)

      assert ActiveTurns.lookup(id, turn) == :not_found
    end

    test "mark_closed is safe when GenServer is not registered" do
      # Hit the schedule_cleanup `_ -> :ok` branch (nil pid path) by
      # briefly unregistering the name. Re-register before returning so
      # other tests aren't affected.
      pid = Process.whereis(ActiveTurns)
      assert is_pid(pid)
      Process.unregister(ActiveTurns)

      try do
        id = "test-#{System.unique_integer()}"
        turn = "t-#{System.unique_integer()}"
        :ok = ActiveTurns.put(id, turn)
        assert :ok = ActiveTurns.mark_closed(id, turn, :done)
        assert ActiveTurns.lookup(id, turn) == {:closed, :done}
      after
        Process.register(pid, ActiveTurns)
      end
    end
  end

  describe "register_subscriber/3" do
    test "returns nil when the slot is empty (first bridge to claim it)" do
      id = "rs-#{System.unique_integer()}"
      turn = "t-#{System.unique_integer()}"
      :ok = ActiveTurns.put(id, turn)

      assert {:ok, nil} = ActiveTurns.register_subscriber(id, turn, self())
    end

    test "returns the prior pid when a new bridge claims an already-held slot" do
      id = "rs-#{System.unique_integer()}"
      turn = "t-#{System.unique_integer()}"
      :ok = ActiveTurns.put(id, turn)

      first = spawn(fn -> Process.sleep(:infinity) end)
      {:ok, nil} = ActiveTurns.register_subscriber(id, turn, first)

      assert {:ok, ^first} = ActiveTurns.register_subscriber(id, turn, self())
    after
      :ok
    end

    test "preserves the turn state when displacing a subscriber" do
      id = "rs-#{System.unique_integer()}"
      turn = "t-#{System.unique_integer()}"
      :ok = ActiveTurns.put(id, turn)

      first = spawn(fn -> Process.sleep(:infinity) end)
      {:ok, nil} = ActiveTurns.register_subscriber(id, turn, first)
      {:ok, ^first} = ActiveTurns.register_subscriber(id, turn, self())

      assert ActiveTurns.lookup(id, turn) == :active
    end

    test "register_subscriber works even if put/2 was never called (raced before AgentRunner registered)" do
      # Defensive: bridge may receive the marker before AgentRunner's
      # `put/2`. register_subscriber should still create the row in
      # `:active` state so the slot is owned.
      id = "rs-#{System.unique_integer()}"
      turn = "t-#{System.unique_integer()}"

      assert {:ok, nil} = ActiveTurns.register_subscriber(id, turn, self())
      assert ActiveTurns.lookup(id, turn) == :active
    end
  end
end
