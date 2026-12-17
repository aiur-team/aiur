defmodule AiurWeb.AnswerTurns.Store do
  @moduledoc """
  Daemon-private answer-turn state: one file per thread holding its ordered turns,
  and one reservation index per budget reservation naming the turn it funds.

  Nothing here is written to the tracker. Files are mode 0600 under the project
  state directory.
  """

  alias Aiur.{JsonStore, Project}

  # One lock for all admissions: a reservation id must stay unique across threads.
  @spec locked(keyword(), (-> result)) :: result | {:error, :state_unavailable} when result: term()
  def locked(opts, fun) do
    with {:ok, dir} <- root(opts), do: :global.trans({{__MODULE__, dir}, self()}, fun, [node()])
  end

  @spec thread(String.t(), keyword()) :: {:ok, map() | nil} | {:error, :state_unavailable}
  def thread(ref, opts), do: read(:threads, ref, opts)

  @spec reservation(String.t(), keyword()) :: {:ok, map() | nil} | {:error, :state_unavailable}
  def reservation(id, opts), do: read(:reservations, id, opts)

  @spec put_thread(map(), keyword()) :: :ok | {:error, term()}
  def put_thread(%{"thread_ref" => ref} = thread, opts), do: write(:threads, ref, thread, opts)

  @spec put_reservation(map(), keyword()) :: :ok | {:error, term()}
  def put_reservation(%{"reservation_id" => id} = index, opts), do: write(:reservations, id, index, opts)

  @spec update_turn(map(), String.t(), (map() -> map())) :: map()
  def update_turn(thread, request_id, fun) do
    Map.update!(thread, "turns", fn turns -> Enum.map(turns, &if(&1["request_id"] == request_id, do: fun.(&1), else: &1)) end)
  end

  @spec turn(map() | nil, String.t()) :: map() | nil
  def turn(nil, _request_id), do: nil
  def turn(thread, request_id), do: Enum.find(thread["turns"], &(&1["request_id"] == request_id))

  defp read(kind, key, opts) do
    with {:ok, path} <- path(kind, key, opts),
         {:ok, value} when is_map(value) or is_nil(value) <- JsonStore.read(path) do
      {:ok, value}
    else
      _invalid -> {:error, :state_unavailable}
    end
  end

  defp write(kind, key, value, opts) do
    with {:ok, path} <- path(kind, key, opts), do: JsonStore.write(path, value, mode: 0o600)
  end

  # Hashing keeps opaque caller ids out of file names.
  defp path(kind, key, opts) do
    with {:ok, dir} <- root(opts) do
      {:ok, Path.join([dir, Atom.to_string(kind), Base.encode16(:crypto.hash(:sha256, key), case: :lower) <> ".json"])}
    end
  end

  defp root(opts) do
    case Keyword.get_lazy(opts, :state_dir, &Project.state_dir/0) do
      {:ok, dir} -> {:ok, Path.join(dir, "answer-turns")}
      dir when is_binary(dir) -> {:ok, Path.join(dir, "answer-turns")}
      _error -> {:error, :state_unavailable}
    end
  end
end
