defmodule Aiur.Events.IdGenerator do
  @moduledoc "Supplies Aiur runtime paths to the durable event counter."

  # aiur:event-bus-boundary-member

  alias Aiur.Config.Paths
  alias Aiur.Events.EventCounter
  require Logger

  @durable_file_name "event-id.json"

  @spec child_spec(keyword()) :: Supervisor.child_spec()
  def child_spec(opts), do: %{id: __MODULE__, start: {__MODULE__, :start_link, [opts]}}

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    opts
    |> Keyword.put_new(:name, __MODULE__)
    |> Keyword.put(:path, opts[:path] || (&default_path/0))
    |> Keyword.put_new(:log_dir, &Paths.log_root_dir/0)
    |> EventCounter.start_link()
  end

  @spec next_id(GenServer.server()) :: pos_integer()
  defdelegate next_id(server \\ __MODULE__), to: EventCounter

  @spec peek(GenServer.server()) :: non_neg_integer()
  defdelegate peek(server \\ __MODULE__), to: EventCounter

  @spec reserve_durable_id(GenServer.server()) :: {:ok, pos_integer()} | {:error, :not_durable}
  defdelegate reserve_durable_id(server \\ __MODULE__), to: EventCounter

  @doc """
  The counter file path: `event-id.json` in the durable runtime state
  directory. When that directory cannot be resolved (no launcher instance key
  or no project identity), the per-launch log directory is the only place
  left; the cold-boot scan of all launches' counters keeps IDs monotonic there
  too.
  """
  @spec default_path() :: Path.t()
  def default_path do
    case Paths.runtime_state_dir() do
      {:ok, dir} ->
        Path.join(dir, @durable_file_name)

      {:error, reason} ->
        Logger.warning(
          "IdGenerator has no runtime state directory (#{inspect(reason)}); " <>
            "using the per-launch log directory, which a restart does not keep"
        )

        legacy_path()
    end
  end

  @doc false
  @spec legacy_path() :: Path.t()
  def legacy_path, do: Path.join(Paths.log_root_dir(), legacy_file_name())

  defp legacy_file_name, do: "#{Paths.repo_name()}.event_id"
end
