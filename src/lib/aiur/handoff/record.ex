defmodule Aiur.Handoff.Record do
  @moduledoc """
  Durable, versioned daemon handoff records and their adoption outcomes.

  An in-daemon record carries the agent's serialized conversation — prompts,
  tool output and the file contents it read — so the record and the directory
  holding it are written owner-only. The archived `.consumed` outcome copy keeps
  the adoption result and drops the conversation.
  """

  require Logger

  alias Aiur.Config.Paths
  alias Aiur.JsonStore
  alias Aiur.Project.Context

  @schema 1
  @default_timeout_ms 1_800_000
  @type result :: {:ok, map()} | :none | {:error, term()}

  @doc "The handoff file under the durable runtime-state root (injectable with :dir)."
  @spec path(keyword()) :: Path.t()
  def path(opts \\ []) do
    root = Keyword.get_lazy(opts, :dir, &default_root/0)
    Path.join([root, "handoff", "current.json"])
  end

  # A project's record lives in its own state root; with no project, today's runtime root.
  defp default_root do
    case Context.current() do
      %Aiur.Project{state_root: root} -> root
      nil -> Paths.runtime_state_dir() |> elem(1)
    end
  end

  # The record can carry a serialized in-daemon conversation: prompts, tool
  # output and file contents the agent read. It is daemon-private state, so both
  # the file and the directory holding it are owner-only.
  @file_mode 0o600
  @dir_mode 0o700

  @doc "Atomically writes a schema-validated record. Keys are normalized through JSON."
  @spec write(map(), keyword()) :: :ok | {:error, term()}
  def write(record, opts \\ []) do
    with {:ok, json} <- Jason.encode(record),
         {:ok, normalized} <- Jason.decode(json),
         {:ok, valid} <- validate(normalized, opts),
         :ok <- ensure_private_dir(Path.dirname(path(opts))) do
      JsonStore.write!(path(opts), valid, mode: @file_mode)
    end
  rescue
    error in [File.Error, Jason.EncodeError, MatchError] -> {:error, error}
  end

  @doc "Reads a compatible, fresh handoff; absent records return :none."
  @spec read(keyword()) :: result()
  def read(opts \\ []) do
    with {:ok, record} <- read_raw(opts), do: validate(record, opts)
  end

  @doc "Reads the unvalidated record so unsupported-schema agents can still be stopped."
  @spec read_raw(keyword()) :: result()
  def read_raw(opts \\ []) do
    case JsonStore.read(path(opts)) do
      {:ok, nil} -> :none
      {:ok, record} when is_map(record) -> {:ok, record}
      {:error, %Jason.DecodeError{}} -> {:error, :schema}
      {:error, reason} -> {:error, reason}
      _ -> {:error, :schema}
    end
  end

  @doc "Validates the version and envelope; older-than-orphan-timeout records are stale."
  @spec validate(term(), keyword()) :: {:ok, map()} | {:error, :schema | :stale}
  def validate(record, opts \\ []) do
    with true <- valid_envelope?(record),
         {:ok, written_at, _} <- DateTime.from_iso8601(record["written_at"]) do
      age = DateTime.diff(Keyword.get_lazy(opts, :now, &DateTime.utc_now/0), written_at, :millisecond)
      if age > orphan_timeout(opts), do: {:error, :stale}, else: {:ok, record}
    else
      _ -> {:error, :schema}
    end
  end

  @doc "Consumes once by atomic rename, then records the per-agent adoption outcome."
  @spec consume(term(), keyword()) :: :ok | {:error, term()}
  def consume(outcome, opts \\ []) do
    file = path(opts)
    timings = if is_integer(opts[:adoption_ms]), do: %{"adoption_ms" => opts[:adoption_ms]}, else: %{}
    :global.trans({{__MODULE__, file}, self()}, fn -> consume_file(file, outcome, timings) end)
  end

  @doc false
  @spec record_cold_poll(Path.t(), String.t(), non_neg_integer()) :: :ok
  def record_cold_poll(file, id, elapsed) do
    :global.trans({{__MODULE__, file}, self()}, fn ->
      archived = file <> ".consumed"

      with {:ok, %{"handoff_id" => ^id} = record} <- JsonStore.read(archived) do
        JsonStore.write!(archived, Map.put(record, "cold_poll_ms", elapsed), mode: @file_mode)
      end
    end)

    :ok
  rescue
    error ->
      Logger.warning("Could not record handoff cold poll timing: #{Exception.message(error)}")
      :ok
  end

  defp consume_file(file, outcome, timings) do
    with {:ok, record} when is_map(record) <- JsonStore.read(file),
         :ok <- File.rename(file, file <> ".consumed") do
      JsonStore.write!(
        file <> ".consumed",
        record
        |> Map.merge(%{"outcome" => outcome, "completed_at" => DateTime.to_iso8601(DateTime.utc_now())})
        |> Map.merge(timings)
        |> drop_saved_conversations(),
        mode: @file_mode
      )
    else
      {:ok, nil} -> {:error, :already_consumed}
      {:error, :enoent} -> {:error, :already_consumed}
      {:error, reason} -> {:error, reason}
      _ -> {:error, :schema}
    end
  rescue
    error in [File.Error, Jason.EncodeError, MatchError] -> {:error, error}
  end

  # The archived copy is the operator-facing outcome report; nothing reads a
  # saved conversation back out of it. Dropping the serialized provider state
  # keeps prompts and tool output from outliving the adoption that used them.
  defp drop_saved_conversations(%{"agents" => agents} = record) when is_list(agents) do
    Map.put(record, "agents", Enum.map(agents, &drop_saved_conversation/1))
  end

  defp drop_saved_conversations(record), do: record

  defp drop_saved_conversation(%{"transport" => %{"provider_state" => _} = transport} = agent),
    do: Map.put(agent, "transport", Map.drop(transport, ["provider_state"]))

  defp drop_saved_conversation(agent), do: agent

  defp ensure_private_dir(dir) do
    case File.mkdir_p(dir) do
      :ok -> File.chmod(dir, @dir_mode)
      {:error, reason} -> {:error, File.Error.exception(action: "make directory", reason: reason, path: dir)}
    end
  end

  defp orphan_timeout(opts) do
    Keyword.get_lazy(opts, :orphan_timeout_ms, fn ->
      case Aiur.Config.settings() do
        {:ok, %{agent: %{relay_orphan_timeout_seconds: seconds}}} -> seconds * 1_000
        _ -> @default_timeout_ms
      end
    end)
  end

  defp valid_envelope?(%{
         "handoff_schema" => @schema,
         "handoff_id" => id,
         "written_at" => written_at,
         "from_version" => version,
         "generation" => generation,
         "config_fingerprint" => fingerprint,
         "agents" => agents
       }) do
    is_binary(id) and id != "" and is_binary(written_at) and is_binary(version) and
      is_integer(generation) and generation >= 0 and is_binary(fingerprint) and is_list(agents) and Enum.all?(agents, &is_map/1)
  end

  defp valid_envelope?(_), do: false
end
