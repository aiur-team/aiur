defmodule Aiur.Retention.Logs do
  @moduledoc false
  alias Aiur.Config.Paths

  @spec candidates(non_neg_integer(), DateTime.t(), keyword()) :: [map()]
  def candidates(0, _now, _opts), do: []

  def candidates(days, now, opts) do
    root = expand_root(Keyword.get(opts, :logs_root))
    cutoff = DateTime.add(now, -days * 86_400, :second)
    current = current_session(root, Keyword.get(opts, :current_log_dir, Paths.log_root_dir()))

    case {real_directory?(root), File.ls(root)} do
      {true, {:ok, entries}} ->
        entries
        |> Enum.map(&Path.join(root, &1))
        |> Enum.filter(&real_directory?/1)
        |> Enum.reject(fn path -> path == current or live_session?(path) end)
        |> Enum.flat_map(&candidate(&1, cutoff))

      _ ->
        []
    end
  end

  @spec root(keyword()) :: Path.t()
  def root(opts), do: expand_root(Keyword.get(opts, :logs_root))

  @spec safe_to_quarantine?(Path.t(), keyword()) :: boolean()
  def safe_to_quarantine?(path, opts) do
    root = expand_root(Keyword.get(opts, :logs_root))

    Path.expand(path) != root and String.starts_with?(Path.expand(path), root <> "/") and
      Path.expand(path) != current_session(root, Keyword.get(opts, :current_log_dir, Paths.log_root_dir())) and
      real_directory?(path) and not live_session?(path)
  end

  defp current_session(root, log_dir) do
    expanded_root = Path.expand(root)
    expanded_log = Path.expand(log_dir)
    prefix = expanded_root <> "/"

    if String.starts_with?(expanded_log, prefix) do
      expanded_log |> Path.relative_to(expanded_root) |> Path.split() |> hd() |> then(&Path.join(expanded_root, &1))
    end
  end

  defp candidate(path, cutoff) do
    modified = latest_mtime(path)
    if match?(%DateTime{}, modified) and DateTime.compare(modified, cutoff) != :gt, do: [%{path: path, repository: nil, rule: :session_logs, bytes: size(path)}], else: []
  end

  defp live_session?(path) do
    with {:ok, content} <- File.read(Path.join(path, ".aiur-owner")),
         pid when is_binary(pid) and pid != "" <- owner_pid(content) do
      process_alive?(pid)
    else
      _ -> false
    end
  end

  defp owner_pid(content), do: content |> String.split("\n") |> Enum.at(1)

  defp process_alive?(pid) do
    case Integer.parse(pid) do
      {_pid, ""} -> process_exists?(pid)
      _ -> false
    end
  end

  defp process_exists?(pid) do
    case System.cmd("kill", ["-0", pid], stderr_to_stdout: true) do
      {_output, 0} -> true
      _ -> false
    end
  end

  defp real_directory?(path) do
    case File.lstat(path) do
      {:ok, %{type: :directory}} -> true
      _ -> false
    end
  end

  defp latest_mtime(path) do
    (Path.wildcard(Path.join(path, "**"), match_dot: true) ++ [path])
    |> Enum.flat_map(fn entry ->
      case File.lstat(entry) do
        {:ok, %{type: type, mtime: mtime}} when type in [:directory, :regular] -> [to_datetime(mtime)]
        _ -> []
      end
    end)
    |> Enum.max_by(&DateTime.to_unix/1, fn -> nil end)
  end

  defp size(path) do
    (Path.wildcard(Path.join(path, "**"), match_dot: true) ++ [path])
    |> Enum.reduce(0, fn entry, total ->
      case File.lstat(entry) do
        {:ok, %{type: :regular, size: bytes}} -> total + bytes
        _ -> total
      end
    end)
  end

  defp to_datetime(value), do: value |> :calendar.datetime_to_gregorian_seconds() |> Kernel.-(62_167_219_200) |> DateTime.from_unix!()

  defp expand_root(nil), do: Path.join(System.user_home!(), ".aiur/logs")
  defp expand_root("~" <> rest), do: Path.expand(System.user_home!() <> rest)
  defp expand_root(path), do: Path.expand(path)
end
