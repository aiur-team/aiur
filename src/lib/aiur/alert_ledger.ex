defmodule Aiur.AlertLedger do
  @moduledoc """
  The project-scoped alert ledger that `Aiur.AlertFeed` reads.

  By default the ledger lives in the durable runtime state directory
  (`Aiur.Config.Paths.runtime_state_dir/0`). Readers depend on
  it surviving a restart: the parked-ready and active-attention reseed after
  boot, and the edge-triggered resolution check. It used to live in the
  per-launch log directory, which is new on every launch (#2722). On first use,
  the newest earlier launch's ledger (and its backfill marker) is adopted once
  through `Aiur.LaunchStateAdoption`, using only this project's exact ledger
  filename (owner/project identity plus hash), never another project's ledger.

  An explicit `:ledger_path`, `:ledger_paths` or `:log_roots` option still
  selects a ledger in those directories.
  """

  require Logger

  alias Aiur.AlertLedger.Tail
  alias Aiur.{AlertTopic, Fs, Jsonl}
  alias Aiur.Config.Paths
  alias Aiur.LaunchStateAdoption

  @ledger_suffix ".alerts.ndjson"
  @backfill_suffix ".alerts.backfill"
  @append_lock_timeout 1_000
  @backfill_lock_timeout 60_000
  @max_bytes 8 * 1_024 * 1_024
  @locks Aiur.AlertLedger.Locks
  @read_all 1_073_741_824

  @spec append(map(), keyword()) :: :ok | {:error, term()}
  def append(alert, opts \\ []) when is_map(alert) do
    appended = alert |> Map.put_new("event", "alert") |> entry(:appended)
    max_bytes = max_bytes(opts)

    if appended.size > max_bytes do
      {:error, {:record_too_large, appended.size, max_bytes}}
    else
      with_lock(opts, fn -> append_locked(path(opts), appended, max_bytes) end)
    end
  rescue
    error -> {:error, error}
  end

  @doc false
  @spec compact(keyword()) :: :ok | {:error, term()}
  def compact(opts \\ []) do
    path = path(opts)
    max_bytes = max_bytes(opts)

    case File.stat(path) do
      {:ok, %{size: size}} when size > max_bytes -> with_lock(opts, fn -> compact_if_needed(path, max_bytes) end)
      {:ok, _stat} -> :ok
      {:error, :enoent} -> :ok
      {:error, _reason} = error -> error
    end
  rescue
    error -> {:error, error}
  end

  @doc false
  @spec read(Path.t(), keyword()) :: [map()]
  def read(path, opts \\ []) when is_binary(path) do
    Tail.read(path, max_bytes(opts))
  end

  @spec path(keyword()) :: Path.t()
  def path(opts \\ []) do
    case Keyword.get(opts, :ledger_path) do
      path when is_binary(path) and path != "" -> path
      _ -> Path.join(log_root(opts), ledger_file_name())
    end
  end

  @spec paths(keyword()) :: [Path.t()]
  def paths(opts \\ []) do
    case Keyword.get(opts, :ledger_paths) do
      paths when is_list(paths) ->
        Enum.filter(paths, &is_binary/1)

      _ ->
        case Keyword.get(opts, :ledger_path) do
          path when is_binary(path) and path != "" -> [path]
          _ -> Enum.map(log_roots(opts), &Path.join(&1, ledger_file_name()))
        end
    end
  end

  @spec backfilled?(keyword()) :: boolean()
  def backfilled?(opts \\ []), do: File.regular?(backfill_marker(opts))

  @spec mark_backfilled(keyword()) :: :ok | {:error, term()}
  def mark_backfilled(opts \\ []) do
    marker = backfill_marker(opts)

    with :ok <- File.mkdir_p(Path.dirname(marker)),
         :ok <- File.write(marker, "complete\n") do
      :ok
    else
      {:error, _reason} = error -> error
    end
  rescue
    error -> {:error, error}
  end

  @spec with_lock(keyword(), (-> term())) :: term()
  def with_lock(opts, fun) when is_list(opts) and is_function(fun, 0) do
    with_named_lock({:append, Path.expand(path(opts))}, Keyword.get(opts, :lock_timeout, @append_lock_timeout), fun)
  end

  @spec with_backfill_lock(keyword(), (-> term())) :: term()
  def with_backfill_lock(opts, fun) when is_list(opts) and is_function(fun, 0) do
    with_external_lock({:backfill, Path.expand(path(opts))}, Keyword.get(opts, :backfill_lock_timeout, @backfill_lock_timeout), fun)
  end

  defp with_named_lock(name, timeout, fun) when is_integer(timeout) and timeout >= 0 do
    lock_key = {__MODULE__, :lock_depth, name}

    case Process.get(lock_key) do
      nil ->
        case acquire_lock(name, timeout) do
          {:ok, lock} ->
            Process.put(lock_key, 1)

            try do
              fun.()
            after
              Process.delete(lock_key)
              release_lock(lock, name)
            end

          {:error, :lock_timeout} = error ->
            error
        end

      depth ->
        Process.put(lock_key, depth + 1)

        try do
          fun.()
        after
          Process.put(lock_key, depth)
        end
    end
  end

  defp with_named_lock(_name, _timeout, _fun), do: {:error, :invalid_lock_timeout}

  defp with_external_lock(name, timeout, fun) when is_integer(timeout) and timeout >= 0 do
    parent = self()
    ref = make_ref()

    holder =
      spawn(fn ->
        parent_monitor = Process.monitor(parent)

        case acquire_lock(name, timeout) do
          {:ok, lock} ->
            send(parent, {:external_lock_acquired, ref, self()})

            receive do
              {:release_external_lock, ^ref} -> :ok
              {:DOWN, ^parent_monitor, :process, ^parent, _reason} -> :ok
            end

            release_lock(lock, name)
            send(parent, {:external_lock_released, ref})

          {:error, :lock_timeout} = error ->
            send(parent, {:external_lock_failed, ref, error})
        end
      end)

    receive do
      {:external_lock_acquired, ^ref, ^holder} ->
        try do
          fun.()
        after
          send(holder, {:release_external_lock, ref})

          receive do
            {:external_lock_released, ^ref} -> :ok
          end
        end

      {:external_lock_failed, ^ref, error} ->
        error
    after
      timeout + 50 ->
        Process.exit(holder, :kill)
        {:error, :lock_timeout}
    end
  end

  defp with_external_lock(_name, _timeout, _fun), do: {:error, :invalid_lock_timeout}

  defp backfill_marker(opts), do: path(opts) <> @backfill_suffix

  # Alerts append on the orchestrator's tick, so the common path uses raw file calls that skip
  # :file_server_2, and creates the directory only when the ledger is missing (#8897).
  defp append_locked(path, appended, max_bytes) do
    case :prim_file.read_file_info(path) do
      {:ok, info} when elem(info, 1) + appended.size <= max_bytes ->
        File.write(path, appended.line, [:append, :raw])

      {:ok, _info} ->
        compact_file(path, appended, max_bytes)

      {:error, :enoent} ->
        with :ok <- File.mkdir_p(Path.dirname(path)), do: File.write(path, appended.line, [:raw])

      {:error, _reason} = error ->
        error
    end
  end

  defp compact_if_needed(path, max_bytes) do
    case File.stat(path) do
      {:ok, %{size: size}} when size > max_bytes -> compact_file(path, nil, max_bytes)
      {:ok, _stat} -> :ok
      {:error, :enoent} -> :ok
      {:error, _reason} = error -> error
    end
  end

  # Writers in another lock domain (a CLI VM, a daemon on :global vs the Registry) can append while
  # this rewrite runs. Their O_APPEND writes land on the old inode, so after the rename the bytes
  # past the offset compaction read are copied onto the new ledger instead of being lost (#8959).
  defp compact_file(path, appended, max_bytes) do
    with {:ok, old} <- :file.open(path, [:read, :binary, :raw]) do
      try do
        with {:ok, entries, offset} <- read_entries(old),
             :ok <- before_rewrite(),
             entries = if(appended, do: entries ++ [appended], else: entries),
             {retained, dropped_active_count} = retained_entries(entries, max_bytes),
             :ok <- warn_dropped(dropped_active_count, path, max_bytes),
             :ok <- Fs.atomic_write(path, Enum.map(retained, & &1.line), fsync: true, mode: 0o600) do
          carry_over(old, offset, path)
        end
      after
        :file.close(old)
      end
    end
  end

  # Test seam: lets a test append from another lock domain between the read and the rename.
  defp before_rewrite do
    case Process.get({__MODULE__, :before_rewrite}) do
      fun when is_function(fun, 0) -> fun.()
      _ -> :ok
    end
  end

  defp warn_dropped(0, _path, _max_bytes), do: :ok

  defp warn_dropped(count, path, max_bytes) do
    Logger.warning("alert_ledger compaction dropped_active_count=#{count} path=#{path} max_bytes=#{max_bytes}")
  end

  defp carry_over(old, offset, path) do
    case :file.pread(old, offset, @read_all) do
      {:ok, late} -> File.write(path, late, [:append, :raw])
      :eof -> :ok
      {:error, _reason} = error -> error
    end
  end

  # Returns the entries and the byte offset after the last one. An undecodable trailing fragment
  # (a line a concurrent writer is still writing) is left past the offset for carry_over.
  defp read_entries(device) do
    {:ok, contents} = with(:eof <- :file.pread(device, 0, @read_all), do: {:ok, ""})
    lines = :binary.split(contents, "\n", [:global])
    tail = List.last(lines)
    {complete, offset} = if Jsonl.decode_line(tail) == :skip, do: {Enum.drop(lines, -1), byte_size(contents) - byte_size(tail)}, else: {lines, byte_size(contents)}

    entries =
      complete
      |> Stream.with_index()
      |> Enum.flat_map(fn {line, index} ->
        case Jsonl.decode_line(line) do
          {:ok, record} -> [entry(record, index, line <> "\n")]
          :skip -> []
        end
      end)

    {:ok, entries, offset}
  rescue
    error -> {:error, error}
  end

  defp entry(record, index), do: entry(record, index, [Jason.encode!(record), "\n"])

  defp entry(record, index, line) do
    line = ensure_newline(line)
    %{index: index, record: record, line: line, size: IO.iodata_length(line)}
  end

  defp ensure_newline(line) when is_binary(line) do
    if String.ends_with?(line, "\n"), do: line, else: [line, "\n"]
  end

  defp ensure_newline(line), do: line

  defp retained_entries([], _max_bytes), do: {[], 0}

  defp retained_entries(entries, max_bytes) do
    newest = List.last(entries)
    active = active_entries(entries)
    selection = select_entry({[], 0, MapSet.new()}, newest, max_bytes)
    {selection, dropped_active_count} = select_active(active, selection, max_bytes)

    # History refills only to the low-water mark. Filled back to the ceiling,
    # the next alert would compact again, so every alert re-read and rewrote
    # the whole ledger once it was full (#8051).
    selection =
      if dropped_active_count == 0 do
        select_history(Enum.reverse(entries), selection, div(max_bytes * 3, 4))
      else
        selection
      end

    {selected, _used_bytes, _selected_indexes} = selection
    {Enum.sort_by(selected, &entry_order/1), dropped_active_count}
  end

  defp active_entries(entries) do
    entries
    |> Enum.reduce(%{}, fn entry, active ->
      case {attention_key(entry.record), AlertTopic.resolved_attention_key(entry.record)} do
        {key, _resolution} when not is_nil(key) -> Map.put(active, key, entry)
        {_key, resolution} when not is_nil(resolution) -> Map.delete(active, resolution)
        _ -> active
      end
    end)
    |> Map.values()
    |> Enum.sort_by(&entry_order/1, :desc)
  end

  defp select_active(active, selection, max_bytes) do
    candidates = Enum.reject(active, &selected?(&1, selection))
    do_select_active(candidates, selection, max_bytes)
  end

  defp do_select_active([], selection, _max_bytes), do: {selection, 0}

  defp do_select_active([entry | rest], selection, max_bytes) do
    case select_entry(selection, entry, max_bytes) do
      ^selection ->
        {updated, dropped_count} = do_select_active(rest, selection, max_bytes)
        {updated, dropped_count + 1}

      updated ->
        do_select_active(rest, updated, max_bytes)
    end
  end

  defp select_history(entries, selection, max_bytes) do
    entries
    |> Enum.reject(&selected?(&1, selection))
    |> Enum.reduce_while(selection, fn entry, selected ->
      case select_entry(selected, entry, max_bytes) do
        ^selected -> {:halt, selected}
        updated -> {:cont, updated}
      end
    end)
  end

  defp select_entry({selected, used_bytes, selected_indexes} = selection, entry, max_bytes) do
    if used_bytes + entry.size <= max_bytes do
      {[entry | selected], used_bytes + entry.size, MapSet.put(selected_indexes, entry.index)}
    else
      selection
    end
  end

  defp selected?(entry, {_selected, _used_bytes, selected_indexes}), do: MapSet.member?(selected_indexes, entry.index)
  defp entry_order(%{index: :appended}), do: :infinity
  defp entry_order(%{index: index}), do: index

  defp attention_key(%{"needs_attention" => true} = record), do: AlertTopic.attention_key(record)
  defp attention_key(_record), do: nil

  defp max_bytes(opts) do
    case Keyword.get(opts, :max_bytes, @max_bytes) do
      value when is_integer(value) and value > 0 -> value
      _ -> @max_bytes
    end
  end

  defp acquire_lock(name, timeout) do
    deadline = System.monotonic_time(:millisecond) + timeout
    do_acquire_lock(name, deadline)
  end

  defp do_acquire_lock(name, deadline) do
    case try_lock(name) do
      {:yes, lock} ->
        {:ok, lock}

      :no ->
        remaining = deadline - System.monotonic_time(:millisecond)

        if remaining > 0 do
          Process.sleep(min(10, remaining))
          do_acquire_lock(name, deadline)
        else
          {:error, :lock_timeout}
        end
    end
  end

  # The ledger is a host-local file, so a node-local Registry entry serializes its writers. A
  # :global name cost two cluster-wide lock round trips per append on the orchestrator's tick
  # (#8959). Processes without the daemon's supervision tree (CLI tools) keep the :global lock.
  defp try_lock(name) do
    if Process.whereis(@locks) do
      case Registry.register(@locks, name, nil) do
        {:ok, _owner} -> {:yes, :local}
        {:error, {:already_registered, _pid}} -> :no
      end
    else
      if :global.register_name(name, self()) == :yes, do: {:yes, :global}, else: :no
    end
  end

  defp release_lock(:local, name), do: Registry.unregister(@locks, name)
  defp release_lock(:global, name), do: :global.unregister_name(name)

  defp log_root(opts), do: List.first(log_roots(opts)) || default_root()

  defp log_roots(opts) do
    case Keyword.get(opts, :log_roots) do
      roots when is_list(roots) -> roots
      _ -> [default_root()]
    end
    |> Enum.filter(&is_binary/1)
    |> Enum.map(&Path.expand/1)
    |> Enum.uniq()
  end

  defp ledger_file_name, do: Paths.project_name() <> @ledger_suffix

  # When the runtime state directory cannot be resolved, the per-launch log
  # directory is the only place left, which keeps the old behavior.
  defp default_root do
    case Paths.runtime_state_dir() do
      {:ok, root} ->
        file_name = ledger_file_name()
        LaunchStateAdoption.adopt_file_once(Path.join(root, file_name), file_name, companions: [@backfill_suffix], empty: "")
        root

      {:error, _reason} ->
        Paths.log_root_dir()
    end
  end
end
