defmodule Aiur.Handoff.TimingsTest do
  use ExUnit.Case, async: false

  import ExUnit.CaptureIO
  import Aiur.DispatcherTestSupport, only: [wait_until: 1]
  alias Aiur.Handoff.{CLI, Record, Timings}
  alias Aiur.Orchestrator.{DispatchCycleCompletion, State}

  test "step logs the step name only when it meets the threshold" do
    logged = ExUnit.CaptureLog.capture_log(fn -> assert :ok = Timings.step("42", :runner, fn -> :ok end, 0) end)
    assert logged =~ "HANDOFF_STEP ticket=42 step=runner ms="
    quiet = ExUnit.CaptureLog.capture_log(fn -> assert :ok = Timings.step("42", :runner, fn -> :ok end, 60_000) end)
    refute quiet =~ "HANDOFF_STEP"
  end

  @tag :tmp_dir
  test "status shows a pending cold poll until it completes and restart reports one slow gap", %{tmp_dir: dir} do
    file = Record.path(dir: dir) <> ".consumed"
    now = DateTime.utc_now()

    Aiur.JsonStore.write!(file, %{
      "handoff_id" => "slow-test",
      "written_at" => DateTime.to_iso8601(DateTime.add(now, -3)),
      "completed_at" => DateTime.to_iso8601(now),
      "adoption_ms" => 9,
      "outcome" => [%{"identifier" => "42", "status" => "adopted", "elapsed_ms" => 7}]
    })

    parent = self()
    emit = fn topic, opts -> send(parent, {topic, opts}) end
    opts = [dir: dir, slow_after_seconds: 2, emit_alert: emit]
    assert capture_io(fn -> CLI.report(opts) end) =~ "adoption=9ms cold_poll=pending workers=42:7ms"
    refute_received {"system.restart.handoff.slow", _}
    capture_io(fn -> CLI.report(Keyword.merge(opts, expected_id: "slow-test", slow_after_seconds: 3)) end)
    refute_received {"system.restart.handoff.slow", _}
    capture_io(fn -> CLI.report(Keyword.put(opts, :expected_id, "slow-test")) end)
    assert_received {"system.restart.handoff.slow", alert}
    assert alert[:needs_attention]
    assert alert[:message] == "Handoff slow-test took 3000ms"
    refute_received {"system.restart.handoff.slow", _}

    lock = {{Record, Record.path(dir: dir)}, self()}
    assert :global.set_lock(lock)

    try do
      dispatch =
        Task.async(fn ->
          Timings.arm_cold_poll("slow-test", dir: dir)
          DispatchCycleCompletion.finish(%State{poll_interval_ms: 60_000})
        end)

      assert {:ok, %{poll_cycles_completed: 1}} = Task.yield(dispatch, 3_000)
      assert capture_io(fn -> CLI.report(opts) end) =~ "cold_poll=pending"
    after
      :global.del_lock(lock)
    end

    wait_until(fn ->
      {:ok, archive} = Aiur.JsonStore.read(file)
      is_integer(archive["cold_poll_ms"])
    end)

    assert capture_io(fn -> CLI.report(opts) end) =~ ~r/adoption=9ms cold_poll=\d+ms workers=42:7ms/
    refute_received {"system.restart.handoff.slow", _}
  end
end
