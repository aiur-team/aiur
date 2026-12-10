defmodule Aiur.FileSnapshotCache do
  @moduledoc """
  Keeps the parsed contents of small daemon-state files in memory.

  The dispatch path re-read and re-decoded the same files for every ticket on
  every poll. Under host CPU pressure each of those dirty-IO reads waited for
  CPU and the dispatch cycle stalled (#8713). A cached value is reused while
  the file's inode, size and mtime are unchanged, so a lookup costs one `stat`
  instead of a read and a full decode. Writers outside the daemon (the CLI)
  still show up because their write changes that signature: JSON stores are
  replaced by an atomic rename (new inode) and journals only grow.

  Without the owning process (CLI, `--no-start`), reads go straight to disk.
  """

  use GenServer

  @table __MODULE__

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts, name: __MODULE__)

  @doc """
  Returns `load.(path)`, reusing the last successful result while the file is
  unchanged. Only `{:ok, value}` results are kept; errors and a missing file
  always call `load` again.
  """
  @spec fetch(Path.t(), (Path.t() -> {:ok, term()} | term())) :: {:ok, term()} | term()
  def fetch(path, load) when is_binary(path) and is_function(load, 1) do
    with {:ok, signature} <- signature(path),
         {:ok, value} <- cached(path, signature) do
      {:ok, value}
    else
      {:miss, signature} -> load_and_store(path, signature, load)
      _no_signature -> load.(path)
    end
  end

  @doc "Drops the cached value for `path`; call after this node writes it."
  @spec invalidate(Path.t()) :: :ok
  def invalidate(path) when is_binary(path) do
    if table?(), do: :ets.delete(@table, path)
    :ok
  rescue
    ArgumentError -> :ok
  end

  @impl true
  def init(_opts) do
    # ETS, not :persistent_term: a journal append changes the value, and a
    # persistent_term put would force a global GC scan each time.
    :ets.new(@table, [:named_table, :public, :set, read_concurrency: true])
    {:ok, %{}}
  end

  defp cached(path, signature) do
    if table?() do
      case :ets.lookup(@table, path) do
        [{^path, ^signature, value}] -> {:ok, value}
        _stale_or_missing -> {:miss, signature}
      end
    else
      :no_cache
    end
  rescue
    ArgumentError -> :no_cache
  end

  defp load_and_store(path, signature, load) do
    case load.(path) do
      {:ok, value} = result ->
        store(path, signature, value)
        result

      other ->
        invalidate(path)
        other
    end
  end

  defp store(path, signature, value) do
    :ets.insert(@table, {path, signature, value})
  rescue
    ArgumentError -> :ok
  end

  defp signature(path) do
    case File.stat(path, time: :posix) do
      {:ok, %File.Stat{type: :regular, inode: inode, size: size, mtime: mtime, ctime: ctime}} ->
        {:ok, {inode, size, mtime, ctime}}

      _other ->
        :no_signature
    end
  end

  defp table?, do: :ets.whereis(@table) != :undefined
end
