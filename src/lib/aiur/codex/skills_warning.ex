defmodule Aiur.Codex.SkillsWarning do
  @moduledoc "Bounded inspection of local Codex skills for startup hazards."

  require Logger

  alias Aiur.Codex.StartupFailure
  alias Aiur.Harness.NativeFork
  alias Aiur.PathSafety

  @max_depth 6
  @max_directories 2_000
  @timeout_ms 150

  @spec warn(Path.t(), String.t() | nil, keyword()) :: :ok
  def warn(workspace, nil, opts) do
    env = Keyword.get(opts, :env, [])
    home = NativeFork.config_dir(:codex, env) || Path.expand("~/.codex")

    case find_node_modules(Path.expand(home, workspace)) do
      nil ->
        :ok

      path ->
        diagnostic = StartupFailure.skills_diagnostic(path)
        Logger.warning(diagnostic)
        StartupFailure.record_skills_warning(Keyword.get(opts, :identifier), Keyword.get(opts, :attempt_id), path)
    end
  end

  # A local scan cannot describe the remote worker's home.
  def warn(_workspace, _worker_host, _opts), do: :ok

  @doc false
  @spec find_node_modules(Path.t(), keyword()) :: Path.t() | nil
  def find_node_modules(home, opts \\ []) do
    max_depth = Keyword.get(opts, :max_depth, @max_depth)
    max_directories = Keyword.get(opts, :max_directories, @max_directories)
    timeout_ms = Keyword.get(opts, :timeout_ms, @timeout_ms)
    list_dir = Keyword.get(opts, :list_dir, &File.ls/1)

    task =
      Task.async(fn ->
        try do
          scan(:queue.in({Path.join(home, "skills"), 0}, :queue.new()), MapSet.new(), max_depth, max_directories, list_dir)
        rescue
          _ -> nil
        catch
          _, _ -> nil
        end
      end)

    case Task.yield(task, timeout_ms) || Task.shutdown(task, :brutal_kill) do
      {:ok, path} -> path
      _ -> nil
    end
  end

  defp scan(_queue, _visited, _max_depth, remaining, _list_dir) when remaining <= 0, do: nil

  defp scan(queue, visited, max_depth, remaining, list_dir) do
    case :queue.out(queue) do
      {:empty, _queue} -> nil
      {{:value, {path, depth}}, rest} -> inspect_directory(path, depth, rest, visited, max_depth, remaining, list_dir)
    end
  end

  defp inspect_directory(path, depth, queue, visited, max_depth, remaining, list_dir) do
    case File.stat(path) do
      {:ok, %File.Stat{type: :directory} = stat} ->
        key = {stat.major_device, stat.minor_device, stat.inode}

        cond do
          Path.basename(path) == "node_modules" ->
            canonical_path(path)

          MapSet.member?(visited, key) ->
            scan(queue, visited, max_depth, remaining, list_dir)

          depth < max_depth ->
            queue = enqueue_children(queue, path, depth, remaining, list_dir)
            scan(queue, MapSet.put(visited, key), max_depth, remaining - 1, list_dir)

          true ->
            scan(queue, MapSet.put(visited, key), max_depth, remaining - 1, list_dir)
        end

      _ ->
        scan(queue, visited, max_depth, remaining, list_dir)
    end
  end

  defp enqueue_children(queue, path, depth, remaining, list_dir) do
    case list_dir.(path) do
      {:ok, entries} ->
        entries = if "node_modules" in entries, do: ["node_modules" | List.delete(entries, "node_modules")], else: entries

        entries
        |> Enum.take(remaining)
        |> Enum.reduce(queue, fn entry, acc -> :queue.in({Path.join(path, entry), depth + 1}, acc) end)

      _ ->
        queue
    end
  end

  defp canonical_path(path) do
    case PathSafety.canonicalize(path) do
      {:ok, canonical} -> canonical
      _ -> path
    end
  end
end
