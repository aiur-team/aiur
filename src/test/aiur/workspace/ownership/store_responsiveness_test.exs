defmodule Aiur.Workspace.Ownership.StoreResponsivenessTest do
  use ExUnit.Case, async: true

  alias Aiur.Workspace.Ownership
  alias Aiur.Workspace.Ownership.Store

  test "reads return the committed receipts while a write is blocked on sync" do
    root = Aiur.TestSupport.tmp_root!("ownership-store-responsiveness")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    test_pid = self()
    sync_calls = :atomics.new(1, [])
    sync = fn -> if :atomics.add_get(sync_calls, 1, 1) == 3, do: wait_for_sync(test_pid), else: :ok end

    store = start_supervised!({Store, name: nil, state_dir: root, sync_fun: sync})
    assert :ok = Store.put("existing", %{generation: 1}, store)

    write = :gen_server.send_request(store, {:put, "pending", %{generation: 2}})
    assert_receive {:sync_started, writer}, 1_000
    delete = :gen_server.send_request(store, {:delete, "existing"})

    try do
      get = :gen_server.send_request(store, {:get, "existing"})
      assert :gen_server.wait_response(get, 1_000) == {:reply, {:ok, %{generation: 1}}}
      assert Store.get("pending", store) == {:ok, nil}
    after
      send(writer, :finish_sync)
    end

    assert :gen_server.wait_response(write, 1_000) == {:reply, :ok}
    assert :gen_server.wait_response(delete, 1_000) == {:reply, :ok}
    assert Store.get("pending", store) == {:ok, %{generation: 2}}
    assert Store.get("existing", store) == {:ok, nil}
  end

  test "activation reports a receipt store timeout instead of losing workspace ownership" do
    root = Aiur.TestSupport.tmp_root!("ownership-store-activation-timeout")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    registry = __MODULE__.Registry
    start_supervised!({Registry, keys: :unique, name: registry})
    test_pid = self()
    sync_calls = :atomics.new(1, [])
    sync = fn -> if :atomics.add_get(sync_calls, 1, 1) == 3, do: wait_for_sync(test_pid, 8_000), else: :ok end
    store = start_supervised!({Store, name: nil, state_dir: root, sync_fun: sync})
    assert {:ok, lease} = Ownership.claim("workspace", registry, store: store)

    activation = Task.async(fn -> Ownership.activate(lease, registry) end)
    assert_receive {:sync_started, writer}, 1_000

    try do
      assert {:error, {:workspace_ownership_unavailable, {:store_unavailable, {:timeout, {GenServer, :call, [^store, {:put, "workspace", _}, 5_000]}}}}} =
               Task.await(activation, 7_000)
    after
      send(writer, :finish_sync)
    end

    assert {:ok, _released} = Ownership.release_and_wait(lease)
  end

  defp wait_for_sync(test_pid, timeout \\ 3_000) do
    send(test_pid, {:sync_started, self()})

    receive do
      :finish_sync -> :ok
    after
      timeout -> {:error, :test_sync_timeout}
    end
  end
end
