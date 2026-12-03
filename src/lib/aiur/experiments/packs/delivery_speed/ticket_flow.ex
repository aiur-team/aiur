defmodule Aiur.Experiments.Packs.DeliverySpeed.TicketFlow do
  @moduledoc false

  alias Aiur.Config
  alias Aiur.Experiments.{Coverage, Observation, Paths}
  alias Aiur.Experiments.Sources.Common
  alias Aiur.Protocol.NodeJSON
  alias Aiur.RunTelemetry

  @ids ~w(creation_to_final_merge hung_tickets no_progress_hours post_merge_open_hours)
  @threshold_hours 48

  @spec metric?(String.t()) :: boolean()
  def metric?(id), do: id in @ids

  @spec activity_metric?(String.t()) :: boolean()
  def activity_metric?(id), do: id in ~w(hung_tickets no_progress_hours)

  @spec window_relative?(String.t()) :: boolean()
  def window_relative?("delivery-speed/" <> id), do: metric?(id)
  def window_relative?(_ref), do: false

  @spec observations([String.t()], map(), map(), tuple()) :: map()
  def observations([], _window, _ctx, _telemetry), do: %{}

  def observations(ids, window, ctx, telemetry) do
    repo = Map.get_lazy(ctx, :repo, &Paths.repo/0)
    data = ctx[:github_window] || %{}
    required = ~w(ticket_history pulls)
    facts = Enum.filter(required, &is_list(data[&1]))

    case Coverage.classify(required, facts, window, window.start) do
      %{state: :captured} = coverage -> calculate(ids, data, window, repo, coverage, ctx, telemetry)
      coverage -> Map.new(ids, &{&1, Common.result(coverage, [])})
    end
  end

  defp calculate(ids, data, window, repo, coverage, ctx, telemetry) do
    {activity, telemetry_partial?} = activity(telemetry, window)
    {states, reasons} = RunTelemetry.ticket_label_suffixes()

    input = %{
      start: DateTime.to_unix(window.start, :millisecond),
      end: DateTime.to_unix(window.end, :millisecond),
      repo: repo,
      prefixes: Map.get_lazy(ctx, :label_prefixes, &prefixes/0),
      stateSuffixes: states,
      reasonSuffixes: reasons,
      thresholdHours: @threshold_hours,
      activity: activity,
      issues: data["ticket_history"],
      pulls: data["pulls"]
    }

    case NodeJSON.call("experiments/ticket_flow.mts", input) do
      {:ok, %{"metrics" => rows, "skipped" => skipped}} ->
        Map.new(ids, &{&1, result(rows[&1], coverage, skipped, data, activity_metric?(&1) and telemetry_partial?)})

      _error ->
        Map.new(ids, &{&1, Common.unavailable(:ticket_history_calculator_unavailable)})
    end
  end

  defp activity({:ok, data}, window) do
    records =
      Map.new(data.tickets, fn {id, ticket} ->
        {id, for(event <- ticket.events, event.event != "comment_received", do: event.timestamp_ms)}
      end)

    lookback = DateTime.add(window.start, -@threshold_hours, :hour)
    missing_history? = is_nil(data.earliest_at) or DateTime.compare(data.earliest_at, lookback) == :gt
    {records, missing_history? or data.partial?}
  end

  defp activity(_error, _window), do: {%{}, true}

  defp result(rows, coverage, skipped, data, telemetry_partial?) do
    observations = Enum.map(rows, &observation/1)
    partial? = skipped > 0 or data["ticket_history_partial"] == true or data["pulls_partial"] == true

    coverage =
      cond do
        partial? -> Map.merge(coverage, %{state: :partial, reason: :github_source_incomplete})
        telemetry_partial? -> Map.merge(coverage, %{state: :partial, reason: :telemetry_incomplete})
        true -> coverage
      end

    Common.result(Map.put(coverage, :filtered, skipped), observations)
  end

  defp observation(row) do
    %Observation{
      unit_id: row["unit_id"],
      value: row["value"],
      at: DateTime.from_unix!(row["at"], :millisecond),
      finished_at: if(row["finished_at"], do: DateTime.from_unix!(row["finished_at"], :millisecond)),
      censored: row["censored"],
      attrs: row["attrs"]
    }
  end

  defp prefixes do
    case Config.settings() do
      {:ok, %{tracker: %{github: %{label_prefix: prefix, peer_prefixes: peers}}, instance: %{ignore: %{label_prefixes: other}}}} -> Enum.uniq([prefix | peers ++ other])
      {:ok, %{tracker: %{github: %{label_prefix: prefix}}}} -> [prefix]
      _other -> ["agent"]
    end
  end
end
