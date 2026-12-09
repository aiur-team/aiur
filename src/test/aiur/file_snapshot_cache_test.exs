defmodule Aiur.FileSnapshotCacheTest do
  use ExUnit.Case, async: false

  alias Aiur.{DispatchBudgetStore, FileSnapshotCache, JsonStore}
  alias Aiur.Tracker.QueueProvenance

  setup do
    dir = Aiur.TestSupport.tmp_root!("file-snapshot-cache")
    File.mkdir_p!(dir)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)
    %{dir: dir}
  end

  defp counting_load(test_pid) do
    fn path ->
      send(test_pid, :loaded)
      {:ok, File.read!(path)}
    end
  end

  test "reuses the loaded value while the file is unchanged", %{dir: dir} do
    path = Path.join(dir, "value.txt")
    File.write!(path, "one")
    load = counting_load(self())

    assert FileSnapshotCache.fetch(path, load) == {:ok, "one"}
    assert FileSnapshotCache.fetch(path, load) == {:ok, "one"}
    assert_received :loaded
    refute_received :loaded
  end

  test "reloads after an append or an atomic replace by another writer", %{dir: dir} do
    path = Path.join(dir, "value.txt")
    File.write!(path, "one")
    load = counting_load(self())
    assert FileSnapshotCache.fetch(path, load) == {:ok, "one"}

    File.write!(path, "-two", [:append])
    assert FileSnapshotCache.fetch(path, load) == {:ok, "one-two"}

    tmp = path <> ".tmp"
    File.write!(tmp, "abcdefg")
    File.rename!(tmp, path)
    assert FileSnapshotCache.fetch(path, load) == {:ok, "abcdefg"}
  end

  test "invalidate forces a reload", %{dir: dir} do
    path = Path.join(dir, "value.txt")
    File.write!(path, "one")
    load = counting_load(self())
    assert {:ok, "one"} = FileSnapshotCache.fetch(path, load)
    assert_received :loaded

    FileSnapshotCache.invalidate(path)
    assert {:ok, "one"} = FileSnapshotCache.fetch(path, load)
    assert_received :loaded
  end

  test "does not keep errors or missing files", %{dir: dir} do
    path = Path.join(dir, "value.txt")
    File.write!(path, "bad")
    parent = self()

    failing = fn _path ->
      send(parent, :loaded)
      {:error, :bad}
    end

    assert FileSnapshotCache.fetch(path, failing) == {:error, :bad}
    assert FileSnapshotCache.fetch(path, failing) == {:error, :bad}
    assert_received :loaded
    assert_received :loaded

    missing = Path.join(dir, "missing.txt")
    assert FileSnapshotCache.fetch(missing, &File.read/1) == {:error, :enoent}
  end

  test "queue provenance sees a write appended by another process", %{dir: dir} do
    path = Path.join(dir, "dispatch-queue-writes.ndjson")
    File.write!(path, ~s|{"issue_id":"7","label":"agent:todo","written_at":"2026-01-01T00:00:00Z"}\n|)

    assert QueueProvenance.matches?("7", "agent:todo", "2026-01-01T00:00:00Z", file: path)
    refute QueueProvenance.matches?("8", "agent:todo", "2026-01-01T00:10:00Z", file: path)

    File.write!(path, ~s|{"issue_id":"8","label":"agent:todo","written_at":"2026-01-01T00:10:01Z"}\n|, [:append])
    assert QueueProvenance.matches?("8", "agent:todo", "2026-01-01T00:10:00Z", file: path)
    refute QueueProvenance.matches?("8", "agent:rework", "2026-01-01T00:10:00Z", file: path)
    refute QueueProvenance.matches?("8", "agent:todo", "2026-01-01T00:20:00Z", file: path)
  end

  describe "dispatch budget store" do
    setup %{dir: dir} do
      path = Path.join(dir, "dispatch-budgets.json")
      previous = Application.get_env(:aiur, :dispatch_budget_store_path)
      Application.put_env(:aiur, :dispatch_budget_store_path, path)

      on_exit(fn ->
        if previous,
          do: Application.put_env(:aiur, :dispatch_budget_store_path, previous),
          else: Application.delete_env(:aiur, :dispatch_budget_store_path)
      end)

      %{path: path}
    end

    test "sees a rewrite by another process and its own writes", %{path: path} do
      assert DispatchBudgetStore.put_lifetime("1", 2) == :ok
      assert DispatchBudgetStore.lifetime("1") == {:ok, 2}

      JsonStore.write!(path, %{"1" => 5, "2" => 1})
      assert DispatchBudgetStore.lifetime("1") == {:ok, 5}

      assert DispatchBudgetStore.reset("1") == :ok
      assert DispatchBudgetStore.lifetime("1") == {:ok, 0}
      assert DispatchBudgetStore.lifetime("2") == {:ok, 1}
    end
  end
end
