defmodule Aiur.Experiments.Packs.DeliverySpeedAvailabilityTest do
  use ExUnit.Case, async: true

  alias Aiur.Experiments.Evaluator

  @hour ~U[2026-10-09 11:00:00Z]
  @down "delivery-speed/daemon_down_minutes"
  @pause "delivery-speed/fleet_pause_events"

  setup do
    root = Path.join(System.tmp_dir!(), "availability-#{System.unique_integer([:positive])}")
    File.mkdir!(root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    paths = %{live: Path.join(root, "telemetry.ndjson"), retained: Path.join(root, "summary.json"), alerts: Path.join(root, "alerts.ndjson")}

    ctx = %{
      telemetry_path: paths.live,
      boot_id: "live",
      telemetry_enabled: true,
      summary_boot_ids: fn -> [] end,
      availability_alert_files: [paths.alerts],
      daemon_events_fun: fn -> [] end
    }

    %{paths: paths, ctx: ctx}
  end

  test "CLI JSON lists both hourly guardrails and their data sources" do
    output = ExUnit.CaptureIO.capture_io(fn -> assert Aiur.ExperimentsCLI.run(verb: :metrics, argv: ["--json"]) == 0 end)
    metrics = Jason.decode!(output)["metrics"]

    for {ref, requires} <- [
          {@down, ~w(daemon_heartbeats daemon_lifecycle cycle_stalled_alerts orchestrator_unresponsive_alerts)},
          {@pause, ~w(global_pause_resume fleet_admission_samples)}
        ] do
      assert %{"kind" => "bucketed", "unit_of_analysis" => "hour", "better" => "lower", "default_direction" => "decrease", "requires" => ^requires} = metrics[ref]
    end
  end

  test "heartbeat gaps, stalls, and shutdowns overlap without double-counting minutes", %{paths: paths, ctx: ctx} do
    write_rows(paths.live, [sample(-60), sample(0), sample(5), sample(120, "second"), sample(125, "second")])
    write_rows(paths.alerts, [alert(-30, "system.dispatch.cycle_stalled"), alert(60, "system.dispatch.cycle_stalled.resolved")])
    lifecycle = [daemon_event(-65, :start, "live"), daemon_event(10, :stop, "live"), daemon_event(120, :start, "second")]
    ctx = %{ctx | daemon_events_fun: fn -> lifecycle end}

    assert %{coverage: %{state: :captured}, observations: [before_hour, after_hour]} = evaluate(@down, -60, 130, ctx)
    assert before_hour.unit_id == "hour:" <> DateTime.to_iso8601(at(-3_600))
    assert_in_delta before_hour.value, 55 / 60, 0.0001
    assert after_hour.value == 2
    assert after_hour.attrs["observed_ms"] == 130_000
  end

  test "a historical window inside a heartbeat gap uses both boundary ticks", %{paths: paths, ctx: ctx} do
    write_rows(paths.live, [sample(-60), sample(120)])

    assert %{coverage: %{state: :captured}, observations: [%{value: 1.0, attrs: %{"observed_ms" => 60_000}}]} = evaluate(@down, 0, 60, ctx)
  end

  test "an open stall ends on the next boot and a retrospective gap supplies historical minutes", %{paths: paths, ctx: ctx} do
    gap = alert(120, "system.daemon.gap") |> Map.put("message", "Retrospective daemon availability gap from #{iso(20)} to #{iso(120)} (cause: unknown).")
    write_rows(paths.alerts, [alert(0, "system.dispatch.cycle_stalled"), gap])
    lifecycle = [daemon_event(120, :start, "live")]
    ctx = %{ctx | daemon_events_fun: fn -> lifecycle end}

    assert %{coverage: %{state: :captured}, observations: [%{value: 2.0}]} = evaluate(@down, 0, 120, ctx)
    assert %{coverage: %{state: :captured}, observations: [%{value: 1.0}]} = evaluate(@down, 60, 120, ctx)
  end

  test "recorded and budget pauses count one episode across an hour boundary", %{paths: paths, ctx: ctx} do
    samples =
      for second <- -10..40//5 do
        attrs = %{
          "fleet_globally_paused" => second >= -5 and second < 20,
          "fleet_admission_signal" => if(second in [15, 20, 25], do: "github_quota")
        }

        sample(second, "live", attrs)
      end

    write_rows(paths.live, [record(-5, "fleet_pause", %{"paused" => true}), record(20, "fleet_pause", %{"paused" => false}) | samples])

    assert %{coverage: %{state: :captured}, observations: [first, second]} = evaluate(@pause, -10, 40, ctx)
    assert first.value == 1
    assert_in_delta first.attrs["paused_minutes"], 5 / 60, 0.0001
    assert second.value == 0
    assert second.attrs["paused_minutes"] == 0.5
    assert %{observations: [%{value: 0, attrs: %{"paused_minutes" => 0.5}}]} = evaluate(@pause, 0, 40, ctx)
  end

  test "retained fleet samples can measure historical budget pauses without treating thinning as an outage", %{paths: paths, ctx: ctx} do
    rows = [
      sample(0, "retained", %{"fleet_agents_effective" => 2}),
      sample(5, "retained", %{"fleet_agents_effective" => 0}),
      sample(10, "retained", %{"fleet_agents_effective" => 2}),
      sample(1_200, "retained", %{"fleet_agents_effective" => 2})
    ]

    File.write!(paths.retained, Jason.encode!(%{"records" => rows}))
    ctx = %{ctx | summary_boot_ids: fn -> ["retained"] end} |> Map.put(:summary_path, fn "retained" -> paths.retained end)

    assert %{coverage: %{state: :partial}, observations: [pause]} = evaluate(@pause, 0, 1_205, ctx)
    assert pause.value == 1
    assert_in_delta pause.attrs["paused_minutes"], 5 / 60, 0.0001
    assert %{coverage: %{state: :partial}, observations: [%{value: downtime, attrs: %{"observed_ms" => 20_000}}]} = evaluate(@down, 0, 1_205, ctx)
    assert downtime == 0
  end

  test "a crash with no stop record counts the time from the last tick to the next boot", %{paths: paths, ctx: ctx} do
    write_rows(paths.live, [sample(0, "old"), sample(5, "old"), sample(910)])
    lifecycle = [daemon_event(0, :start, "old"), daemon_event(910, :start, "live")]
    ctx = %{ctx | daemon_events_fun: fn -> lifecycle end}

    assert %{coverage: %{state: :captured}, observations: [%{value: minutes, attrs: %{"observed_ms" => 910_000}}]} = evaluate(@down, 0, 910, ctx)
    assert_in_delta minutes, 905 / 60, 0.0001

    File.rm!(paths.live)
    assert %{observations: [%{value: minutes}]} = evaluate(@down, 0, 910, ctx)
    assert_in_delta minutes, 910 / 60, 0.0001
  end

  test "an unresponsive orchestrator remains down after an overlapping dispatch stall resolves", %{paths: paths, ctx: ctx} do
    write_rows(paths.live, for(seconds <- 0..180//5, do: sample(seconds)))

    write_rows(paths.alerts, [
      alert(0, "system.dispatch.cycle_stalled"),
      alert(30, "system.orchestrator.unresponsive"),
      alert(60, "system.dispatch.cycle_stalled.resolved"),
      alert(120, "system.orchestrator.unresponsive.resolved")
    ])

    assert %{coverage: %{state: :captured}, observations: [%{value: 2.0, attrs: %{"observed_ms" => 180_000}}]} = evaluate(@down, 0, 180, ctx)
  end

  test "global pause records count one event with positive capacity in retained and live windows", %{paths: paths, ctx: ctx} do
    retained = global_pause_rows("retained", 0)
    live = global_pause_rows("live", 3_600)
    File.write!(paths.retained, Jason.encode!(%{"records" => retained}))
    write_rows(paths.live, live)
    ctx = %{ctx | summary_boot_ids: fn -> ["retained"] end} |> Map.put(:summary_path, fn "retained" -> paths.retained end)

    for offset <- [0, 3_600] do
      assert %{coverage: %{state: :captured}, observations: [%{value: 1, attrs: attrs}]} = evaluate(@pause, offset, offset + 35, ctx)
      assert attrs["observed_ms"] == 35_000
      assert attrs["paused_minutes"] == 0.25
    end
  end

  defp global_pause_rows(boot, offset) do
    samples = for seconds <- 0..35//5, do: sample(offset + seconds, boot, %{"fleet_globally_paused" => false})
    [record(offset + 6, "fleet_pause", %{"paused" => true}, boot), record(offset + 21, "fleet_pause", %{"paused" => false}, boot) | samples]
  end

  test "hours without evidence have no sample", %{ctx: ctx} do
    for ref <- [@down, @pause] do
      assert %{coverage: %{state: :not_captured, reason: :availability_history_missing}, observations: []} = evaluate(ref, 0, 60, ctx)
    end
  end

  defp evaluate(ref, start, finish, ctx), do: Evaluator.observations([ref], %{start: at(start), end: at(finish)}, ctx)[ref]
  defp at(seconds), do: DateTime.add(@hour, seconds)
  defp iso(seconds), do: DateTime.to_iso8601(at(seconds))

  defp sample(seconds, boot \\ "live", attrs \\ %{}) do
    defaults = %{"actor" => "_daemon", "fleet_capacity_status" => "current", "fleet_agents_occupied" => 0, "fleet_agents_effective" => 2}
    record(seconds, "resource", Map.merge(defaults, attrs), boot)
  end

  defp record(seconds, kind, attrs, boot \\ "live") do
    %{schema_version: 3, kind: kind, timestamp: iso(seconds), recorded_at: iso(seconds), boot_id: boot, sequence: abs(seconds), record_id: "#{boot}:#{kind}:#{seconds}", attributes: attrs}
  end

  defp daemon_event(seconds, kind, boot), do: %{at: at(seconds), kind: kind, run_id: boot}
  defp alert(seconds, topic), do: %{"timestamp" => iso(seconds), "topic" => topic}
  defp write_rows(path, rows), do: File.write!(path, Enum.map(rows, &[Jason.encode!(&1), "\n"]))
end
