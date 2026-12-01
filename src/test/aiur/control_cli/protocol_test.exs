defmodule Aiur.ControlCLI.ProtocolTest do
  use Aiur.TestSupport, async: false

  import ExUnit.CaptureIO

  alias Aiur.ControlCLI.Protocol

  test "regression guard: exit and error markers match the launcher's literals" do
    engine = Aiur.EngineSource.text()

    assert Protocol.exit_marker() == "__AIUR_CONTROL_EXIT__:"
    assert Protocol.error_marker() == "__AIUR_CONTROL_ERROR__:"
    assert engine =~ Protocol.exit_marker()
    assert engine =~ Protocol.error_marker()
  end

  test "guarded/2 reports a DecisionStore timeout against the timed-out server" do
    store = Process.whereis(Aiur.DecisionStore)
    :ok = :sys.suspend(store)

    output =
      try do
        capture_io(fn ->
          assert :ok = Protocol.guarded("commands repair", fn -> GenServer.call(Aiur.DecisionStore, :health, 25) end)
        end)
      after
        :ok = :sys.resume(store)
      end

    assert [error, "__AIUR_CONTROL_EXIT__:124"] = String.split(output, "\n", trim: true)
    assert error =~ "__AIUR_CONTROL_ERROR__:aiur: commands repair query timed out after 25ms. Outcome is unknown."
    assert error =~ "Aiur.DecisionStore mailbox="
    refute error =~ "Orchestrator mailbox="
  end

  test "guarded/2 turns a raise into one error line and exit 1" do
    output = capture_io(fn -> assert :ok = Protocol.guarded("x", fn -> raise "boom" end) end)

    assert output == "__AIUR_CONTROL_ERROR__:aiur: x query failed (boom)\n__AIUR_CONTROL_EXIT__:1\n"
  end
end
