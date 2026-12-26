defmodule Aiur.Codex.RpcTest do
  use ExUnit.Case, async: true

  alias Aiur.Codex.{Handshake, Rpc}

  # Queue each response before the timed read starts. Only the thread/start
  # result is intentionally silent, even if the test host is busy.
  defmodule SilentThread do
    use GenServer

    def start_link(owner), do: GenServer.start_link(__MODULE__, owner)

    @impl true
    def init(owner), do: {:ok, {owner, :initialize}}

    @impl true
    def handle_call({:command, line}, _from, {owner, :initialize}) do
      %{"method" => "initialize", "id" => id} = Jason.decode!(line)
      emit(owner, Jason.encode!(%{"id" => id, "result" => %{}}))
      {:reply, true, {owner, :initialized}}
    end

    def handle_call({:command, line}, _from, {owner, :initialized}) do
      %{"method" => "initialized"} = Jason.decode!(line)
      {:reply, true, {owner, :start}}
    end

    def handle_call({:command, line}, _from, {owner, :start}) do
      %{"method" => "thread/start"} = Jason.decode!(line)
      emit(owner, "MCP helper is starting")
      emit(owner, "token=do-not-expose")
      {:reply, true, {owner, :silent}}
    end

    def handle_call(:acknowledge, _from, state), do: {:reply, :ok, state}

    defp emit(owner, line), do: send(owner, {self(), {:data, {:eol, line}}})
  end

  describe "startup_response_timeout_ms/1" do
    test "floors at thirty seconds without shortening larger timeouts" do
      assert Rpc.startup_response_timeout_ms(5_000) == 30_000
      assert Rpc.startup_response_timeout_ms(60_000) == 60_000
    end
  end

  describe "await_startup_response/2" do
    test "returns the matching result and skips unrelated JSON" do
      command = """
      printf '%s\\n' '{"id":1,"result":{"skip":true}}'
      printf '%s\\n' '{"id":42,"result":{"ok":true}}'
      """

      port = script_port(command)

      assert {:ok, %{"ok" => true}} = Rpc.await_startup_response(port, 42)
    end
  end

  test "a silent thread start reports its phase, elapsed time, and redacted stderr" do
    relay = start_supervised!({SilentThread, self()})

    log =
      ExUnit.CaptureLog.capture_log([level: :warning], fn ->
        policies = %{approval_policy: "never", thread_sandbox: "read-only"}

        assert {:error, {:response_timeout, %{method: "thread/start", elapsed_ms: elapsed_ms, stderr: stderr}}} =
                 Handshake.establish(relay, "/ws", policies, nil, timeout_ms: 100)

        assert elapsed_ms >= 100
        assert stderr =~ "MCP helper is starting"
        assert stderr =~ "[redacted sensitive output]"
        refute stderr =~ "do-not-expose"
      end)

    assert log =~ "Codex response stream output: MCP helper is starting"
    assert log =~ "startup response timed out: method=thread/start"
    refute log =~ "do-not-expose"
  end

  test "initialize and thread resume timeouts retain their distinct methods" do
    policies = %{approval_policy: "never", thread_sandbox: "read-only"}

    for {method, run} <- [
          {"initialize", fn port -> Handshake.send_initialize(port, timeout_ms: 50) end},
          {"thread/resume", fn port -> Handshake.resume_thread(port, "/ws", policies, "prior-thread", timeout_ms: 50) end}
        ] do
      port = script_port("exec cat >/dev/null")

      try do
        assert {:error, {:response_timeout, %{method: ^method, elapsed_ms: elapsed_ms, stderr: ""}}} = run.(port)
        assert elapsed_ms >= 50
      after
        Port.close(port)
      end
    end
  end

  describe "send_message/2" do
    test "writes a JSON line and raises on a closed port" do
      port = script_port("cat")

      assert true = Rpc.send_message(port, %{"id" => 1, "method" => "ping"})
      assert_receive {^port, {:data, {:eol, line}}}, 1_000
      assert Jason.decode!(line) == %{"id" => 1, "method" => "ping"}

      true = Port.close(port)

      assert_raise ArgumentError, fn ->
        Rpc.send_message(port, %{"id" => 2})
      end
    end
  end

  defp script_port(command) do
    Port.open({:spawn_executable, String.to_charlist(System.find_executable("bash"))}, [
      :binary,
      :exit_status,
      :stderr_to_stdout,
      args: [~c"-lc", String.to_charlist(command)],
      line: 64_000
    ])
  end
end
