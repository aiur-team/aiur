defmodule Aiur.WorkflowEngine.Store do
  @moduledoc false

  alias Aiur.Fs
  alias Aiur.WorkflowEngine.Runtime

  @spec definitions(Path.t()) :: {:ok, [map()]} | {:error, term()}
  def definitions(directory) do
    with {:ok, entries} <- list(directory, ".yaml") do
      entries
      |> Enum.reduce_while({:ok, []}, &append_definition(directory, &1, &2))
      |> case do
        {:ok, definitions} -> {:ok, Enum.reverse(definitions)}
        error -> error
      end
    end
  end

  defp append_definition(directory, filename, {:ok, definitions}) do
    case definition(directory, Path.rootname(filename)) do
      {:ok, item} -> {:cont, {:ok, [item | definitions]}}
      error -> {:halt, error}
    end
  end

  @spec definition(Path.t(), term()) :: {:ok, map()} | {:error, term()}
  def definition(directory, id) when is_binary(id) do
    with true <- Regex.match?(~r/\A[a-z][a-z0-9_-]{0,39}\z/, id),
         filename = Path.join(directory, id <> ".yaml"),
         {:ok, stat} <- File.stat(filename),
         true <- stat.type == :regular and stat.size <= 128_000,
         {:ok, definition} <- Aiur.Yaml.read_from_file(filename),
         {:ok, %{"id" => ^id} = validated} <- Runtime.run(%{op: "validate", definition: definition}) do
      {:ok, validated}
    else
      {:ok, _} -> {:error, {:invalid_workflow, "definition ID must match filename"}}
      {:error, :enoent} -> {:error, :not_found}
      {:error, _} = error -> error
      false -> {:error, {:invalid_workflow, "invalid definition name or file size"}}
    end
  end

  def definition(_directory, _id), do: {:error, {:invalid_workflow, "invalid definition name"}}

  @spec keys(Path.t()) :: {:ok, [String.t()]} | {:error, term()}
  def keys(root) do
    with {:ok, files} <- list(root, ".json"), do: {:ok, Enum.map(files, &Path.rootname/1)}
  end

  @spec read(Path.t(), String.t()) :: {:ok, map()} | {:error, term()}
  def read(root, key) do
    with {:ok, json} <- File.read(path(root, key)),
         {:ok, %{"version" => 1, "attempts" => attempts, "current" => current, "events" => events, "ticket" => %{}, "definition" => %{"stages" => stages}} = instance} <- Jason.decode(json),
         true <- is_list(attempts) and is_map(current) and is_list(events) and is_list(stages) do
      {:ok, instance}
    else
      {:error, :enoent} -> {:error, :not_found}
      {:error, reason} -> {:error, reason}
      _ -> {:error, :unsupported_workflow_version}
    end
  end

  @spec write(Path.t(), String.t(), map()) :: :ok | {:error, term()}
  def write(root, key, instance) do
    with :ok <- ensure_root(root),
         :ok <- Fs.atomic_write(path(root, key), Jason.encode!(instance), mode: 0o600, fsync: true) do
      Fs.sync_directory(root)
    end
  end

  defp ensure_root(root) do
    if File.dir?(root) do
      :ok
    else
      with :ok <- File.mkdir_p(root), do: Fs.sync_directory(Path.dirname(root))
    end
  end

  @spec key(String.t()) :: String.t()
  def key(id), do: :crypto.hash(:sha256, id) |> Base.encode16(case: :lower)

  defp path(root, key), do: Path.join(root, key <> ".json")

  defp list(root, extension) do
    case File.ls(root) do
      {:ok, entries} -> {:ok, entries |> Enum.filter(&String.ends_with?(&1, extension)) |> Enum.sort()}
      {:error, :enoent} -> {:ok, []}
      {:error, _} = error -> error
    end
  end
end
