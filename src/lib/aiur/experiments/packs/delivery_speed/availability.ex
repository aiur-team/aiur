defmodule Aiur.Experiments.Packs.DeliverySpeed.Availability do
  @moduledoc false

  alias Aiur.Experiments.Observation
  alias Aiur.Experiments.Packs.DeliverySpeed.AvailabilitySource
  alias Aiur.Experiments.Sources.Common

  @ids ~w(daemon_down_minutes fleet_pause_events)

  @spec metric?(String.t()) :: boolean()
  def metric?(id), do: id in @ids

  @spec observations([String.t()], map(), map()) :: map()
  def observations([], _window, _ctx), do: %{}

  def observations(ids, window, ctx) do
    start = DateTime.to_unix(window.start, :millisecond)
    finish = DateTime.to_unix(window.end, :millisecond)
    {records, incomplete?} = AvailabilitySource.load(window, ctx)

    case run([to_string(start), to_string(finish)], [records, "\n"]) do
      {:ok, output} ->
        groups = output |> String.split("\n", trim: true) |> Enum.group_by(&(String.split(&1, "\t", parts: 2) |> hd()))
        Map.new(ids, &{&1, result(&1, Map.fetch!(groups, &1), start, incomplete?)})

      :unavailable ->
        Map.new(ids, &{&1, Common.unavailable(:availability_calculator_unavailable)})
    end
  end

  defp result(_id, [_coverage], _start, _incomplete?), do: Common.result(%{state: :not_captured, reason: :availability_history_missing}, [])

  defp result(id, [coverage | rows], start, incomplete?) do
    partial? = incomplete? or String.ends_with?(coverage, "\ttrue")
    coverage = if partial?, do: %{state: :partial, reason: :availability_history_incomplete}, else: %{state: :captured}
    Common.result(coverage, Enum.map(rows, &observation(id, &1, start)))
  end

  defp observation(id, row, start) do
    [^id, hour, observed, active, events] = String.split(row, "\t")
    hour = String.to_integer(hour)
    at = DateTime.from_unix!(max(start, hour), :millisecond)
    unit = hour |> DateTime.from_unix!(:millisecond) |> DateTime.truncate(:second) |> DateTime.to_iso8601()
    minutes = String.to_integer(active) / 60_000
    attrs = %{"observed_ms" => String.to_integer(observed)}

    case id do
      "daemon_down_minutes" -> %Observation{unit_id: "hour:" <> unit, at: at, value: minutes, attrs: attrs}
      "fleet_pause_events" -> %Observation{unit_id: "hour:" <> unit, at: at, value: String.to_integer(events), attrs: Map.put(attrs, "paused_minutes", minutes)}
    end
  end

  defp run(args, input) do
    executable = Application.app_dir(:aiur, "priv/experiment-availability")
    port = Port.open({:spawn_executable, executable}, [:binary, :exit_status, args: args])

    try do
      true = Port.command(port, input)
      collect(port, [])
    after
      if Port.info(port), do: Port.close(port)
    end
  rescue
    _error in [ArgumentError, ErlangError] -> :unavailable
  end

  defp collect(port, output) do
    receive do
      {^port, {:data, data}} -> collect(port, [data | output])
      {^port, {:exit_status, 0}} -> {:ok, output |> Enum.reverse() |> IO.iodata_to_binary()}
      {^port, {:exit_status, _status}} -> :unavailable
    after
      5_000 -> :unavailable
    end
  end
end
