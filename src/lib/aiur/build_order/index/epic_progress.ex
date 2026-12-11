defmodule Aiur.BuildOrder.Index.EpicProgress do
  @moduledoc false
  alias Aiur.Lane

  @spec compute(list(), map() | list(), map(), map(), map()) :: map()
  def compute(general, rows, history, sources, lane_matches \\ %{}) do
    labelled_rows = Enum.filter(rows, fn {_id, row} -> Map.has_key?(history, row.num) end)
    source_reason = source_reason(sources)
    observed_at = observed_at(sources)

    epics = Map.new(general, fn epic -> {epic.key, progress(epic, labelled_rows, history, source_reason, observed_at, lane_matches)} end)
    %{lanes: epics, meta: meta(general, labelled_rows, history, source_reason, observed_at, lane_matches)}
  end

  defp observed_at(sources) do
    timestamps = Enum.map([:history, :agents, :queue, :open_tickets], &get_in(sources, [&1, :observed_at]))
    if Enum.all?(timestamps, &is_integer/1), do: Enum.min(timestamps)
  end

  defp meta(_general, _rows, _history, reason, observed_at, _lane_matches) when not is_nil(reason),
    do: %{unmatched: nil, observed_at: observed_at, reason: reason}

  defp meta(general, rows, history, nil, observed_at, lane_matches) do
    if incomplete_labels?(rows, history) do
      %{unmatched: nil, observed_at: observed_at, reason: incomplete_reason()}
    else
      unmatched =
        Enum.count(rows, fn {_id, row} ->
          labels = history |> Map.fetch!(row.num) |> Map.fetch!(:labels)
          not Enum.any?(general, &matches?(&1, row.num, labels, lane_matches))
        end)

      %{unmatched: unmatched, observed_at: observed_at, reason: nil}
    end
  end

  defp progress(_epic, _rows, _history, reason, now, _lane_matches) when not is_nil(reason),
    do: %{closed: nil, open: nil, total: nil, observed_at: now, reason: reason}

  defp progress(epic, rows, history, nil, now, lane_matches) do
    if incomplete_for_epic?(epic, rows, history, lane_matches) do
      %{closed: nil, open: nil, total: nil, observed_at: now, reason: incomplete_reason()}
    else
      count_progress(epic, rows, history, now, lane_matches)
    end
  end

  defp count_progress(epic, rows, history, now, lane_matches) do
    members = Enum.filter(rows, fn {_id, row} -> matches?(epic, row.num, Map.fetch!(history, row.num).labels, lane_matches) end)

    closed = Enum.count(members, fn {_id, row} -> row.sec == "hist" end)
    total = length(members)
    %{closed: closed, open: total - closed, total: total, observed_at: now, reason: nil}
  end

  defp source_reason(sources) do
    case source_failures(sources) do
      [] -> nil
      failures -> Enum.join(failures, ", ")
    end
  end

  defp incomplete_for_epic?(epic, rows, history, lane_matches) do
    Enum.any?(rows, fn {_id, row} ->
      case Map.get(history, row.num) do
        %{labels: labels} = history_row when is_list(labels) ->
          Map.get(history_row, :labels_complete) == false and not matches?(epic, row.num, labels, lane_matches)

        _ ->
          true
      end
    end)
  end

  defp matches?(epic, number, labels, lane_matches) do
    case Map.fetch(lane_matches, number) do
      {:ok, keys} -> epic.key in keys
      :error -> Lane.matches?(epic, labels)
    end
  end

  defp incomplete_reason, do: "Some ticket labels are incomplete"

  defp source_failures(sources) do
    sources
    |> Enum.filter(fn {key, source} -> key in [:history, :agents, :queue, :open_tickets] and source_incomplete?(key, source) end)
    |> Enum.map(fn {key, source} -> "#{key}:#{source.reason || source.state}" end)
  end

  defp source_incomplete?(key, source),
    do: source.state in ["unavailable", "incomplete", "unsupported"] or (key == :open_tickets and source.truncated)

  defp incomplete_labels?(rows, history) do
    Enum.any?(rows, fn {_id, row} ->
      case Map.get(history, row.num) do
        %{labels: labels} = history_row when is_list(labels) -> Map.get(history_row, :labels_complete) == false
        _ -> true
      end
    end)
  end
end
