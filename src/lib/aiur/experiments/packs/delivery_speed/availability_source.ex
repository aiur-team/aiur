defmodule Aiur.Experiments.Packs.DeliverySpeed.AvailabilitySource do
  @moduledoc false

  alias Aiur.AlertLedger
  alias Aiur.Experiments.Sources.Common
  alias Aiur.Experiments.{TelemetryHistory, TelemetryReader}
  alias Aiur.RunTelemetry
  alias Aiur.RunTelemetry.Dataset.Source

  @read_options [
    keep_kinds: ~w(resource restart fleet_pause),
    attribute_keys: %{"restart" => ~w(event daemon_started_at), "fleet_pause" => ~w(paused)},
    projection: :fleet,
    availability: true
  ]
  @empty %{samples: [], records: [], state: :complete}

  @spec load(map(), map()) :: {iodata(), boolean()}
  def load(window, ctx) do
    {live, retained} = telemetry(window, ctx)
    lifecycle = Map.get(ctx, :daemon_events_fun, &configured_daemon_events/0).()
    alerts = Map.get_lazy(ctx, :availability_alert_files, &AlertLedger.paths/0) |> Enum.flat_map(&AlertLedger.read/1)
    rows = [Enum.flat_map(lifecycle, &lifecycle_row/1), Enum.flat_map(alerts, &alert_row/1), telemetry_rows(live, "live"), telemetry_rows(retained, "retained")]
    {rows, live.state != :complete or retained.state != :complete}
  end

  defp configured_daemon_events do
    case Application.get_env(:aiur, :experiment_daemon_events) do
      {module, function, args} -> apply(module, function, args)
      nil -> []
    end
  end

  defp telemetry(window, ctx) do
    if Map.get_lazy(ctx, :telemetry_enabled, &RunTelemetry.telemetry_enabled?/0), do: read_telemetry(window, ctx), else: {@empty, @empty}
  end

  defp read_telemetry(window, ctx) do
    boot = Map.get_lazy(ctx, :boot_id, &RunTelemetry.boot_id/0)
    paths = Map.get_lazy(ctx, :telemetry_path, &RunTelemetry.telemetry_file/0) |> List.wrap() |> Source.discover_files()
    sources = Enum.map(paths, &%{path: &1, format: :ndjson})
    opts = Keyword.merge(Map.get(ctx, :telemetry_reader_options, []), @read_options)
    {:ok, live} = TelemetryReader.read(window, sources, Keyword.merge(opts, history: true, sample_boundaries: true, max_records: 100_000))
    {:ok, retained} = TelemetryHistory.read(boot, Map.put(ctx, :telemetry_reader_options, opts))
    {live, retained}
  end

  defp telemetry_rows(data, tick_kind) do
    [Enum.flat_map(data.samples, &sample_rows(&1, tick_kind)), Enum.flat_map(data.records, &record_rows/1)]
  end

  defp sample_rows(%{timestamp_ms: at, boot_id: boot} = sample, kind) when is_integer(at) and is_binary(boot) do
    id = Base.url_encode64(boot)
    [row([kind, at, id]), pause_state(sample, at, id)]
  end

  defp sample_rows(_sample, _kind), do: []

  defp pause_state(%{fleet_capacity_status: status} = sample, at, boot) when status in ["current", nil] do
    quota? = sample[:fleet_admission_signal] == "github_quota"
    effective = sample["fleet_agents_effective"]
    global = sample[:fleet_globally_paused]

    cond do
      is_boolean(global) -> row(["state", at, boot, global, quota? or effective == 0])
      is_integer(effective) or quota? -> row(["legacy", at, boot, false, quota? or effective == 0])
      true -> []
    end
  end

  defp pause_state(_sample, _at, _boot), do: []

  defp record_rows(%{kind: "fleet_pause", timestamp_ms: at, boot_id: boot, attributes: %{"paused" => paused}}) when is_boolean(paused),
    do: row(["pause", at, Base.url_encode64(boot), paused])

  defp record_rows(%{kind: "restart", boot_id: boot, timestamp: timestamp, attributes: %{"event" => "daemon_restart"} = attrs}),
    do: lifecycle_row(%{kind: :start, run_id: boot, at: Common.timestamp(attrs["daemon_started_at"]) || timestamp})

  defp record_rows(_record), do: []

  defp lifecycle_row(%{kind: kind, at: %DateTime{} = at, run_id: boot}) when kind in [:start, :stop] and is_binary(boot),
    do: row([kind, ms(at), Base.url_encode64(boot)])

  defp lifecycle_row(_record), do: []

  defp alert_row(%{"topic" => topic, "timestamp" => at} = alert) do
    case {topic, Common.timestamp(at)} do
      {"system.dispatch.cycle_stalled", %DateTime{} = at} -> row(["stall", ms(at), "dispatch"])
      {"system.dispatch.cycle_stalled.resolved", %DateTime{} = at} -> row(["recovered", ms(at), "dispatch"])
      {"system.orchestrator.unresponsive", %DateTime{} = at} -> row(["stall", ms(at), "orchestrator"])
      {"system.orchestrator.unresponsive.resolved", %DateTime{} = at} -> row(["recovered", ms(at), "orchestrator"])
      {"system.daemon.gap", %DateTime{}} -> retrospective_gap(alert["message"])
      _ -> []
    end
  end

  defp alert_row(_alert), do: []

  defp retrospective_gap(message) when is_binary(message) do
    with [_, from, to] <- Regex.run(~r/^Retrospective daemon availability gap from (\S+) to (\S+) /, message),
         %DateTime{} = from <- Common.timestamp(from),
         %DateTime{} = to <- Common.timestamp(to) do
      row(["outage", ms(from), ms(to)])
    else
      _ -> []
    end
  end

  defp retrospective_gap(_message), do: []

  defp row(fields), do: [Enum.map_join(fields, "\t", &to_string/1), "\n"]
  defp ms(at), do: DateTime.to_unix(at, :millisecond)
end
