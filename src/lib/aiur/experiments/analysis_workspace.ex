defmodule Aiur.Experiments.AnalysisWorkspace do
  @moduledoc """
  Copies an experiment's frozen inputs into its analysis workspace (#8745).

  Workers do not read `~/.aiur` directly. At dispatch the files below are
  copied, read-only, into `.aiur-runtime/experiment/<id>/` under the workspace
  of the analysis ticket (the workspace directory is named for the ticket).
  """

  require Logger

  alias Aiur.Experiments.{AnalysisRequests, Paths}

  @relative_dir ".aiur-runtime/experiment"
  @files ~w(spec.json annotations.ndjson journal.ndjson report/contract.json report/analysis-input.json)

  @spec relative_dir() :: Path.t()
  def relative_dir, do: @relative_dir

  @spec install(Path.t() | nil) :: :ok | {:error, term()}
  def install(workspace) when is_binary(workspace) do
    case experiment_id(Path.basename(workspace)) do
      nil -> :ok
      id -> copy(id, Path.join([workspace, @relative_dir, id]))
    end
  rescue
    error ->
      Logger.warning("analysis input copy failed workspace=#{workspace} error=#{Exception.message(error)}")
      {:error, {:analysis_input_copy_failed, Exception.message(error)}}
  end

  def install(_workspace), do: :ok

  # An unreadable experiments store (or none) means this is not an analysis workspace.
  defp experiment_id(ticket) do
    lookup(ticket)
  rescue
    _error -> nil
  end

  defp lookup(ticket) do
    case Paths.ids() do
      {:ok, ids} -> Enum.find(ids, &open_for_ticket?(&1, ticket))
      _error -> nil
    end
  end

  defp open_for_ticket?(id, ticket) do
    case AnalysisRequests.history(id) do
      {:ok, rows} -> Enum.any?(AnalysisRequests.latest(rows), &(&1["state"] == "open" and to_string(get_in(&1, ["ticket", "number"])) == ticket))
      _error -> false
    end
  end

  defp copy(id, target) do
    snapshots = Path.wildcard(Path.join(Paths.file(id, "snapshots"), "*.r*.json")) |> Enum.map(&Path.relative_to(&1, Paths.experiment(id)))

    for relative <- @files ++ snapshots, File.regular?(Paths.file(id, relative)) do
      destination = Path.join(target, relative)
      File.mkdir_p!(Path.dirname(destination))
      File.rm(destination)
      File.cp!(Paths.file(id, relative), destination)
      File.chmod!(destination, 0o444)
    end

    :ok
  end
end
