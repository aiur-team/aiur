defmodule Aiur.BuildQueue.BlockedProbeTest do
  use ExUnit.Case, async: false
  alias Aiur.BuildQueue.Server
  alias Aiur.Config.Schema

  defmodule Boundary do
    @owner :build_queue_blocked_probe_test

    def open_issue_labels(_age) do
      send(@owner, {:probe, self()})

      receive do
        :answer -> {:ok, %{}, 1_000}
      end
    end

    def load, do: {:ok, %{queues: [], items: [], edges: [], intents: [], latches: []}}
    def save(_document), do: :ok
    def status(_ids), do: :unavailable
  end

  defmodule CrashingBoundary do
    def open_issue_labels(_age), do: exit(:tracker_probe_failed)
    defdelegate load(), to: Boundary
    defdelegate save(document), to: Boundary
    defdelegate status(ids), to: Boundary
  end

  defmodule DelayedCrashBoundary do
    @owner :build_queue_blocked_probe_test

    def open_issue_labels(_age) do
      send(@owner, {:probe, self()})

      receive do
        :crash -> exit(:tracker_probe_failed)
      end
    end

    defdelegate load(), to: Boundary
    defdelegate save(document), to: Boundary
    defdelegate status(ids), to: Boundary
  end

  test "a blocked first label read neither holds start_link nor :status, and the server starts once it answers" do
    Process.register(self(), :build_queue_blocked_probe_test)
    owner = self()
    settings = %Schema{build_queue: %Schema.BuildQueue{enabled: true}, tracker: %Schema.Tracker{}, polling: %Schema.Polling{}}

    opts = [
      name: nil,
      settings: {:ok, settings},
      tracker: Boundary,
      store: Boundary,
      claim_probe: Boundary,
      exchange: :absent_blocked_probe_exchange,
      schedule: fn _, message, _ -> send(owner, {:scheduled, message}) end
    ]

    {elapsed_us, pid} = :timer.tc(fn -> start_supervised!({Server, opts}) end)
    assert elapsed_us < 1_000_000
    assert GenServer.call(pid, :status, 1_000) == :initializing
    assert {:error, :initializing} = GenServer.call(pid, :recover, 1_000)
    refute_received {:scheduled, :tick}

    assert_receive {:probe, probe}, 1_000
    send(probe, :answer)
    assert_receive {:scheduled, :tick}, 1_000
    assert GenServer.call(pid, :status, 1_000) == :running
  end

  test "a crashing first label read does not take down the server" do
    settings = %Schema{build_queue: %Schema.BuildQueue{enabled: true}, tracker: %Schema.Tracker{}, polling: %Schema.Polling{}}

    opts = [
      name: nil,
      settings: {:ok, settings},
      tracker: CrashingBoundary,
      store: Boundary,
      claim_probe: Boundary,
      exchange: :absent_crashing_probe_exchange,
      schedule: fn _, _, _ -> :ok end
    ]

    pid = start_supervised!({Server, opts})

    assert Process.alive?(pid)
    assert GenServer.call(pid, :status, 1_000) == :running
  end

  test "a delayed first label read crash recovers queue capability without taking down the server" do
    Process.register(self(), :build_queue_blocked_probe_test)
    owner = self()
    settings = %Schema{build_queue: %Schema.BuildQueue{enabled: true}, tracker: %Schema.Tracker{}, polling: %Schema.Polling{}}

    opts = [
      name: nil,
      settings: {:ok, settings},
      tracker: DelayedCrashBoundary,
      store: Boundary,
      claim_probe: Boundary,
      exchange: :absent_delayed_crashing_probe_exchange,
      schedule: fn _, message, _ -> send(owner, {:scheduled, message}) end
    ]

    pid = start_supervised!({Server, opts})
    assert GenServer.call(pid, :status, 1_000) == :initializing
    assert_receive {:probe, probe}, 1_000

    send(probe, :crash)

    assert_receive {:scheduled, :tick}, 1_000
    assert Process.alive?(pid)
    assert GenServer.call(pid, :status, 1_000) == :running
  end
end
