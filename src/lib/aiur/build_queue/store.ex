defmodule Aiur.BuildQueue.Store do
  @moduledoc """
  Crash-safe persistence for the versioned build queue document.

  Only a missing file starts empty. Unreadable or invalid state returns an
  error without modifying the file. Undecodable legacy error outcomes are
  archived while their intent records retain the failed state.
  """

  require Logger

  alias Aiur.BuildQueue.{Model, OutcomeQuarantine}
  alias Aiur.Config.Paths
  alias Aiur.{Fs, JsonStore}

  @empty %{queues: [], items: [], edges: [], intents: [], latches: []}

  @spec load() :: {:ok, Model.t()} | {:error, {:read_failed, term()}}
  def load do
    with {:ok, path} <- resolve_path(),
         {:ok, persisted} <- JsonStore.read(path, :missing),
         {:ok, document, rejected} <- decode(persisted),
         :ok <- OutcomeQuarantine.archive(path, rejected) do
      {:ok, document}
    else
      {:error, reason} ->
        {:error, {:read_failed, reason}}
    end
  end

  @spec save(Model.t()) :: :ok | {:error, term()}
  def save(document) do
    case resolve_path() do
      {:ok, path} -> persist(path, document)
      {:error, reason} -> {:error, {:path_unavailable, reason}}
    end
  end

  @spec rebuild(Model.t()) :: :ok | {:error, term()}
  def rebuild(document) do
    with {:ok, path} <- resolve_path(),
         :ok <- quarantine(path) do
      persist(path, document)
    end
  end

  defp quarantine(path) do
    case File.read(path) do
      {:error, :enoent} ->
        :ok

      {:error, reason} ->
        {:error, {:read_failed, reason}}

      {:ok, body} ->
        if match?({:ok, _, _}, decode_body(body)), do: {:error, :store_present}, else: backup(path, body)
    end
  end

  defp decode_body(body) do
    with {:ok, data} <- Jason.decode(body), do: decode(data)
  end

  # A retry must still see the corrupt file if writing the replacement fails.
  defp backup(path, body) do
    with :ok <- Fs.atomic_write(path <> ".corrupt-#{System.system_time(:nanosecond)}", body, fsync: true, mode: 0o600) do
      Fs.sync_directory(Path.dirname(path))
    end
  end

  defp persist(path, document) do
    JsonStore.write!(path, Model.encode(document))
  rescue
    error ->
      Logger.warning("Build queue state could not be persisted at #{path}: #{Exception.message(error)}")
      {:error, {:write_failed, error.__struct__, Exception.message(error)}}
  end

  defp resolve_path do
    with {:ok, directory} <- Paths.build_queue_dir() do
      {:ok, Path.join(directory, "queue.json")}
    end
  end

  defp decode(:missing), do: {:ok, @empty, []}

  defp decode(persisted) do
    case Model.decode(persisted) do
      {:ok, document} -> {:ok, document, []}
      {:error, {:invalid, ["intents", _, "outcome"]}} -> OutcomeQuarantine.recover(persisted)
      error -> error
    end
  end
end
