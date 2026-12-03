defmodule Aiur.ExecutorWakeInbox.Spool do
  @moduledoc false

  # A wake is written here by the caller before the inbox is told to take it, so
  # an inbox that is slow to answer, or restarts with the request still in its
  # mailbox, cannot lose it (#8248). One file per wake: a file is either fully
  # renamed into place or absent, so the drain never races a half-written append.
  # The inbox deletes a file only after the wake reached the journal.

  require Logger

  alias Aiur.Fs

  @spec dir(Path.t()) :: Path.t()
  def dir(pending_path), do: pending_path <> ".spool"

  @doc "Registers the spool for a named inbox so callers can find it without a call."
  @spec register(term(), Path.t()) :: :ok
  def register(name, dir) when is_atom(name) and not is_nil(name), do: :persistent_term.put({__MODULE__, name}, dir)
  def register(_name, _dir), do: :ok

  # Only a live inbox: a stale registration would park a wake where nobody
  # drains it, while the synchronous fallback fails loudly instead.
  @spec lookup(GenServer.server()) :: Path.t() | nil
  def lookup(server) when is_atom(server) do
    if Process.whereis(server), do: :persistent_term.get({__MODULE__, server}, nil)
  end

  def lookup(server) when is_pid(server) do
    case Process.info(server, :registered_name) do
      {:registered_name, name} when is_atom(name) -> lookup(name)
      _ -> nil
    end
  end

  def lookup(_server), do: nil

  @spec write(Path.t(), map()) :: :ok | {:error, term()}
  def write(dir, record) do
    stamp = System.os_time(:nanosecond) |> Integer.to_string() |> String.pad_leading(20, "0")
    name = "#{stamp}-#{System.unique_integer([:positive, :monotonic])}.json"

    with :ok <- File.mkdir_p(dir) do
      Fs.atomic_write(Path.join(dir, name), Jason.encode!(record), fsync: true, mode: 0o600)
    end
  end

  @doc "Spooled wakes in write order, skipping the paths already taken."
  @spec read(Path.t(), MapSet.t()) :: [{Path.t(), map()}]
  def read(dir, taken) do
    case File.ls(dir) do
      {:ok, names} ->
        names
        |> Enum.filter(&String.ends_with?(&1, ".json"))
        |> Enum.sort()
        |> Enum.map(&Path.join(dir, &1))
        |> Enum.reject(&MapSet.member?(taken, &1))
        |> Enum.flat_map(&read_file/1)

      {:error, _reason} ->
        []
    end
  end

  defp read_file(path) do
    with {:ok, body} <- File.read(path), {:ok, %{} = record} <- Jason.decode(body) do
      [{path, record}]
    else
      other ->
        # Set aside so later drains do not trip on it again; the bytes are kept for diagnosis.
        Logger.error("executor_wake_spool phase=unreadable path=#{path} reason=#{inspect(other)}")
        _ = File.rename(path, path <> ".unreadable")
        []
    end
  end

  @spec delete(MapSet.t()) :: :ok
  def delete(paths), do: Enum.each(paths, &File.rm/1)
end
