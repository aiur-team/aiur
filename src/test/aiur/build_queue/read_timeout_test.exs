defmodule Aiur.BuildQueue.ReadTimeoutTest do
  use Aiur.TestSupport

  defmodule SlowRead do
    use GenServer
    def start_link(owner), do: GenServer.start_link(__MODULE__, owner)
    def init(owner), do: {:ok, owner}

    def handle_call(:read_model, _from, owner) do
      send(owner, :read_started)

      receive do
        :release -> {:reply, %{status: :running}, owner}
      end
    end
  end

  test "read model timeout with no prior read reports the timeout, not an unavailable store" do
    pid = start_supervised!({SlowRead, self()})
    assert %{status: :read_timeout, queues: []} = Aiur.BuildQueue.show(pid)
    assert_received :read_started
    send(pid, :release)
  end
end
