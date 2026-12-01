defmodule Aiur.Handoff.TimingsTest do
  use ExUnit.Case, async: false

  import ExUnit.CaptureIO
  alias Aiur.Handoff.{CLI, Record, Timings}
  alias Aiur.Orchestrator.{DispatchCycleCompletion, State}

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

    Timings.arm_cold_poll("slow-test", dir: dir)
    assert %{poll_cycles_completed: 1} = DispatchCycleCompletion.finish(%State{poll_interval_ms: 60_000})
    assert capture_io(fn -> CLI.report(opts) end) =~ ~r/adoption=9ms cold_poll=\d+ms workers=42:7ms/
    refute_received {"system.restart.handoff.slow", _}
  end
end
