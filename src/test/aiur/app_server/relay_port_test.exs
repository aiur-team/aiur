defmodule Aiur.AppServer.RelayPortTest do
  use Aiur.TestSupport

  alias Aiur.AppServer.{Adapter, RelayPort, Rpc, Transport}
  alias Aiur.Config.Paths

  test "enabled relay delivers lines, exit status and provider metadata" do
    {:ok, relay} = Adapter.start_port(File.cwd!(), "printf 'ready\\n'; read line; printf '%s\\n' \"$line\"; exit 7")
    assert is_pid(relay)
    metadata = Transport.metadata(relay)
    assert metadata.provider_pid == metadata.pgid
    assert metadata.relay_pid != metadata.provider_pid
    assert File.exists?(Path.join(metadata.directory, "relay.json"))
    assert_receive {^relay, {:data, {:eol, "ready"}}}, 5_000
    :ok = Transport.acknowledge(relay)
    assert Transport.command(relay, "hello\n")
    assert_receive {^relay, {:data, {:eol, "hello"}}}, 5_000
    :ok = Transport.acknowledge(relay)
    assert_receive {^relay, {:exit_status, 7}}, 5_000
    assert Transport.close(relay)
    assert_stopped(metadata.relay_pid)
    assert_stopped(metadata.provider_pid)
  end

  test "relay errors distinguish storage failure from an unknown cause" do
    for {error, expected} <- [{"io_failure", :io_failure}, {"unexpected", :unknown}] do
      {:ok, relay} = Adapter.start_port(File.cwd!(), "exec cat")

      try do
        socket = :sys.get_state(relay).socket
        frame = Jason.encode!(%{op: "error", error: error}) <> "\n"
        send(relay, {:tcp, socket, frame})

        assert {:error, {:relay_error, ^expected}} = Rpc.with_timeout_response(relay, 42, 1_000, "", "Test")
      after
        Transport.close(relay)
      end
    end
  end

  test "a closed relay socket reports disconnection rather than a provider exit status" do
    {:ok, relay} = Adapter.start_port(File.cwd!(), "exec cat")

    try do
      send(relay, {:tcp_closed, :test_socket})

      assert {:error, {:relay_disconnected, :closed}} = Rpc.with_timeout_response(relay, 42, 1_000, "", "Test")
    after
      Transport.close(relay)
    end
  end

  test "close acknowledges a pending frame before stopping the relay" do
    {:ok, relay} = Adapter.start_port(File.cwd!(), "read go; printf 'pending\\n'; sleep 30")

    on_exit(fn ->
      if is_pid(relay) and Process.alive?(relay) do
        _ =
          try do
            Transport.acknowledge(relay)
          rescue
            _ -> :ok
          end

        _ =
          try do
            Transport.close(relay)
          rescue
            _ -> :ok
          end
      end
    end)

    assert is_pid(relay)
    :ok = Transport.manual_acknowledgements(relay)
    assert Transport.command(relay, "go\n")
    assert_receive {^relay, {:data, {:eol, "pending"}}}, 5_000
    assert Transport.metadata(relay).acked_offset == 0

    closer = Task.async(fn -> Transport.close(relay) end)
    result = Task.yield(closer, 1_000)

    if is_nil(result), do: Task.shutdown(closer, :brutal_kill)
    assert result == {:ok, true}
  end

  test "future guard: disabled relay retains the direct Port path" do
    {:ok, port} = Adapter.start_port(File.cwd!(), "printf 'direct\\n'", fn _ -> :ok end, relay: false)
    assert is_port(port)
    assert_receive {^port, {:data, {:eol, "direct"}}}, 5_000
  end

  test "future guard: missing relay script falls back once to direct Port" do
    workspace = Aiur.TestSupport.tmp_root!("relay-missing-script")
    File.mkdir_p!(workspace)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace) end)

    {:ok, port} = Adapter.start_port(workspace, "printf 'fallback\\n'", fn _ -> :ok end, relay_script: "/missing/agent_relay.py")
    assert is_port(port)
    assert_receive {^port, {:data, {:eol, "fallback"}}}, 5_000
    {:ok, root} = Paths.runtime_state_dir()
    assert Path.wildcard(Path.join([root, "agent-relays", "*.#{Paths.sanitize(Path.basename(workspace))}.*"])) == []
  end

  test "future guard: assert_stopped fails while the process is still running" do
    port = Port.open({:spawn_executable, System.find_executable("sleep")}, [:binary, args: ["5"]])
    pid = Port.info(port, :os_pid) |> elem(1)

    try do
      error = assert_raise ExUnit.AssertionError, fn -> assert_stopped(pid, 1) end
      assert error.message =~ "process #{pid} still running"
    after
      Port.close(port)
    end
  end

  test "relay preserves oversized lines and non-UTF8 provider bytes" do
    command = ~S|python3 -c 'import sys; sys.stdout.buffer.write(b"x" * 1048583 + b"\n\xff\n"); sys.stdout.flush()'|
    {:ok, relay} = Adapter.start_port(File.cwd!(), command)
    assert is_pid(relay)
    assert_receive {^relay, {:data, {:noeol, chunk}}}, 5_000
    assert chunk == String.duplicate("x", 1_048_576)
    assert_receive {^relay, {:data, {:eol, "xxxxxxx"}}}, 5_000
    :ok = Transport.acknowledge(relay)
    assert_receive {^relay, {:data, {:eol, <<255>>}}}, 5_000
    :ok = Transport.acknowledge(relay)
    Transport.close(relay)
  end

  # A Codex thread/resume reply carries the whole thread history on one line
  # (14.8 MB on an Open-Games worker). The relay drops a controller that takes
  # over a second to drain a frame, and a resume that never arrives fails every
  # retry of the same thread with :port_closed.
  test "a line of tens of megabytes arrives whole, before the relay's drain timeout drops the controller" do
    size = 24 * 1_048_576
    command = ~s|python3 -c 'import sys; sys.stdout.write("x" * #{size} + "\\n"); sys.stdout.flush(); sys.stdin.read()'|
    {:ok, relay} = Adapter.start_port(File.cwd!(), command)

    assert receive_line(relay, 0) == size
    :ok = Transport.acknowledge(relay)
    refute_received {^relay, {:exit_status, _status}}
    Transport.close(relay)
  end

  defp receive_line(relay, bytes) do
    receive do
      {^relay, {:data, {:noeol, chunk}}} -> receive_line(relay, bytes + byte_size(chunk))
      {^relay, {:data, {:eol, chunk}}} -> bytes + byte_size(chunk)
      {^relay, {:exit_status, status}} -> flunk("relay dropped the controller (exit #{status}) after #{bytes} bytes")
    after
      30_000 -> flunk("line not delivered after #{bytes} bytes")
    end
  end

  test "detach keeps provider alive and a higher generation can reconnect" do
    {:ok, relay} = Adapter.start_port(File.cwd!(), "exec cat")
    assert is_pid(relay)
    assert Transport.command(relay, "first\n")
    assert_receive {^relay, {:data, {:eol, "first"}}}, 5_000
    :ok = Transport.acknowledge(relay)
    metadata = RelayPort.call(relay, :detach)
    assert metadata.acked_offset == 6
    assert Aiur.ProcessTree.process_alive?(metadata.provider_pid)
    assert {:error, _} = RelayPort.attach(metadata.directory, metadata.generation, metadata.acked_offset)
    assert {:ok, next} = RelayPort.attach(metadata.directory, metadata.generation + 1, metadata.acked_offset)
    assert Transport.command(next, "second\n")
    assert_receive {^next, {:data, {:eol, "second"}}}, 5_000
    :ok = Transport.acknowledge(next)
    refute_receive {^next, {:data, {:eol, "first"}}}, 100
    Transport.close(next)
  end

  test "generation is stable per boot and advances on the next boot identity" do
    {:ok, root} = Paths.runtime_state_dir()
    root = Path.join(root, "agent-relays")
    generation = RelayPort.generation(root)
    assert RelayPort.generation(root) == generation
    Aiur.Boot.remark()
    assert RelayPort.generation(root) == generation + 1
  end

  defp assert_stopped(pid, attempts \\ 50)
  defp assert_stopped(pid, 0), do: flunk("process #{pid} still running")

  defp assert_stopped(pid, attempts) do
    case File.read("/proc/#{pid}/stat") do
      {:ok, stat} ->
        if stat |> String.split(") ") |> List.last() |> String.starts_with?("Z ") do
          :ok
        else
          Process.sleep(10)
          assert_stopped(pid, attempts - 1)
        end

      {:error, :enoent} ->
        :ok

      {:error, :esrch} ->
        :ok
    end
  end
end
