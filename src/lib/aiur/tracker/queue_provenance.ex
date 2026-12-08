defmodule Aiur.Tracker.QueueProvenance do
  @moduledoc false

  alias Aiur.{Config.Paths, FileSnapshotCache, Journal}

  @filename "dispatch-queue-writes.ndjson"

  @doc "Records a successful local queue-label write in daemon-private state."
  @spec record(String.t(), String.t()) :: :ok | {:error, term()}
  def record(issue_id, label) when is_binary(issue_id) and is_binary(label) do
    with {:ok, dir} <- Paths.decision_state_dir(),
         path <- Application.get_env(:aiur, :dispatch_queue_provenance_file, Path.join(dir, @filename)),
         :ok <- Journal.prepare(Path.dirname(path), path) do
      result = Journal.append(path, %{issue_id: issue_id, label: label, written_at: DateTime.utc_now() |> DateTime.to_iso8601()})
      FileSnapshotCache.invalidate(path)
      result
    end
  rescue
    error -> {:error, {:provenance_exception, Exception.message(error)}}
  end

  @doc """
  Returns whether a timestamped local queue write matches the latest GitHub label event.

  The journal is parsed once into a per-issue index and reused until the file
  changes, so a label decision costs one `stat`, not a full decode (#8713).
  """
  @spec matches?(String.t(), String.t(), String.t() | nil, keyword()) :: boolean()
  def matches?(issue_id, label, created_at, opts \\ []) do
    path = Keyword.get(opts, :file, Keyword.get(opts, :dispatch_queue_provenance_file, provenance_file()))

    with timestamp when is_binary(timestamp) <- created_at,
         {:ok, event_time, _offset} <- DateTime.from_iso8601(timestamp),
         {:ok, index} <- FileSnapshotCache.fetch(path, &load_index/1) do
      index
      |> Map.get(issue_id, [])
      |> Enum.any?(&write_matches?(&1, label, event_time))
    else
      _ -> false
    end
  end

  @doc false
  @spec load_index(Path.t()) :: {:ok, %{String.t() => [{String.t(), DateTime.t()}]}} | {:error, term()}
  def load_index(path) do
    with {:ok, contents} <- File.read(path) do
      index =
        contents
        |> String.split("\n", trim: true)
        |> Enum.reduce(%{}, fn line, index ->
          case parse_record(line) do
            {:ok, issue_id, write} -> Map.update(index, issue_id, [write], &[write | &1])
            :skip -> index
          end
        end)

      {:ok, index}
    end
  end

  defp parse_record(line) do
    with {:ok, %{"issue_id" => issue_id, "label" => label, "written_at" => timestamp}} when is_binary(issue_id) and is_binary(label) <-
           Jason.decode(line),
         true <- is_binary(timestamp),
         {:ok, write_time, _offset} <- DateTime.from_iso8601(timestamp) do
      {:ok, issue_id, {label, write_time}}
    else
      _ -> :skip
    end
  end

  defp write_matches?({label, write_time}, label, event_time),
    do: DateTime.diff(event_time, write_time, :millisecond) in -5_000..0

  defp write_matches?(_write, _label, _event_time), do: false

  defp provenance_file do
    case Paths.decision_state_dir() do
      {:ok, dir} -> Application.get_env(:aiur, :dispatch_queue_provenance_file, Path.join(dir, @filename))
      _error -> ""
    end
  end
end
