defmodule AiurWeb.RefreshRelayTest do
  use ExUnit.Case, async: true
  alias AiurWeb.RefreshRelay

  # Synchronizes on deliveries and mailbox order, never on the 500 ms flush timer (#6211).
  test "latest values survive a slow consumer, unrelated messages are ignored, owner exit cleans up" do
    parent = self()
    owner = spawn(fn -> forward_until_stop(parent) end)

    {:ok, relay} = GenServer.start_link(RefreshRelay, {owner, fn -> send(parent, :subscribed) end, [:changed, :health]})
    assert_receive :subscribed, 1_000
    on_exit(fn -> if Process.alive?(owner), do: Process.exit(owner, :kill) end)
    monitor = Process.monitor(relay)

    # Suspended, the relay cannot start its timer until the whole burst is queued ahead of the flush.
    burst(relay, fn ->
      for n <- 1..5_000, do: send(relay, {:changed, n})
      send(relay, {:health, :stale})
      send(relay, {:ignored, 1})
      send(relay, {})
    end)

    assert_receive {:owner, {:coalesced_refresh, ^relay, messages}}, 10_000
    assert Enum.sort(messages) == [{:changed, 5_000}, {:health, :stale}]

    burst(relay, fn -> for n <- 1..5_000, do: send(relay, {:changed, n}) end)
    # get_state queues behind the burst, so it sees every message handled and no timer armed.
    state = :sys.get_state(relay)
    assert state.pending == %{changed: {:changed, 5_000}}
    assert state.waiting?
    assert state.timer == nil
    refute_received {:owner, _}

    GenServer.cast(relay, :ack)
    assert_receive {:owner, {:coalesced_refresh, ^relay, [{:changed, 5_000}]}}, 10_000
    send(owner, :stop)
    assert_receive {:DOWN, ^monitor, :process, ^relay, :normal}, 10_000
  end

  test "disconnected sockets do not subscribe" do
    socket = %Phoenix.LiveView.Socket{}
    assert RefreshRelay.mount(socket, fn -> flunk("unexpected subscription") end, [:changed]) == socket
  end

  defp burst(relay, send_all) do
    :sys.suspend(relay)
    send_all.()
    :sys.resume(relay)
  end

  defp forward_until_stop(parent) do
    receive do
      :stop -> :ok
      message ->
        send(parent, {:owner, message})
        forward_until_stop(parent)
    end
  end
end
