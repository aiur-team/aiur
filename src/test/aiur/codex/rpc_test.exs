defmodule Aiur.Codex.RpcTest do
  use ExUnit.Case, async: true

  alias Aiur.Codex.{Handshake, Rpc}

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
    port =
      script_port("""
      IFS= read -r initialize
      printf '%s\\n' '{"id":1,"result":{}}'
      IFS= read -r initialized
      IFS= read -r thread_start
      printf '%s\\n' 'MCP helper is starting' >&2
      printf '%s\\n' 'token=do-not-expose' >&2
      exec cat >/dev/null
      """)

    try do
      log =
        ExUnit.CaptureLog.capture_log([level: :warning], fn ->
          policies = %{approval_policy: "never", thread_sandbox: "read-only"}

          assert {:error, {:response_timeout, %{method: "thread/start", elapsed_ms: elapsed_ms, stderr: stderr}}} =
                   Handshake.establish(port, "/ws", policies, nil, timeout_ms: 100)

          assert elapsed_ms >= 100
          assert stderr =~ "MCP helper is starting"
          assert stderr =~ "[redacted sensitive output]"
          refute stderr =~ "do-not-expose"
        end)

      assert log =~ "Codex response stream output: MCP helper is starting"
      assert log =~ "startup response timed out: method=thread/start"
      refute log =~ "do-not-expose"
    after
      Port.close(port)
    end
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
