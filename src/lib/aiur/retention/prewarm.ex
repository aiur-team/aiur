defmodule Aiur.Retention.Prewarm do
  @moduledoc false
  alias Aiur.Config.Paths

  @spec candidates(non_neg_integer(), DateTime.t(), keyword()) :: [map()]
  def candidates(0, _now, _opts), do: []

  def candidates(days, now, opts) do
    if Keyword.get(opts, :prewarm_enabled?, false) do
      []
    else
      root = Path.expand(Keyword.get(opts, :prewarm_root, Paths.repo_state_root()))
      cutoff = DateTime.add(now, -days * 86_400, :second)

      root
      |> children()
      |> Enum.flat_map(&candidate(&1, root, cutoff))
    end
  end

  @spec root(keyword()) :: Path.t()
  def root(opts), do: Path.expand(Keyword.get(opts, :prewarm_root, Paths.repo_state_root()))

  @spec safe_to_quarantine?(Path.t(), keyword()) :: boolean()
  def safe_to_quarantine?(path, opts) do
    root = Path.expand(Keyword.get(opts, :prewarm_root, Paths.repo_state_root()))
    expanded = Path.expand(path)

    not Keyword.get(opts, :prewarm_enabled?, false) and Path.basename(expanded) == "latest" and String.starts_with?(expanded, root <> "/") and
      real_directory?(root) and real_directory?(Path.dirname(Path.dirname(expanded))) and
      real_directory?(Path.dirname(expanded)) and real_directory?(expanded)
  end

  defp children(root) do
    with {:ok, %{type: :directory}} <- File.lstat(root),
         {:ok, owners} <- File.ls(root) do
      Enum.flat_map(owners, &owner_repositories(root, &1))
    else
      _ -> []
    end
  end

  defp candidate(path, root, cutoff) do
    latest = Path.join(path, "latest")

    with {:ok, %{type: :directory}} <- File.lstat(path),
         {:ok, %{type: :directory}} <- File.lstat(latest),
         %DateTime{} = modified <- latest_mtime(latest),
         true <- DateTime.compare(modified, cutoff) != :gt do
      [%{path: latest, repository: Path.relative_to(path, root), rule: :prewarm_base, bytes: size(latest)}]
    else
      _ -> []
    end
  end

  defp owner_repositories(root, owner) do
    owner_path = Path.join(root, owner)

    with {:ok, %{type: :directory}} <- File.lstat(owner_path),
         {:ok, repos} <- File.ls(owner_path) do
      Enum.map(repos, &Path.join(owner_path, &1))
    else
      _ -> []
    end
  end

  defp latest_mtime(path) do
    (Path.wildcard(Path.join(path, "**"), match_dot: true) ++ [path])
    |> Enum.flat_map(fn entry ->
      case File.lstat(entry) do
        {:ok, %{type: type, mtime: mtime}} when type in [:directory, :regular] ->
          [mtime |> :calendar.datetime_to_gregorian_seconds() |> Kernel.-(62_167_219_200) |> DateTime.from_unix!()]

        _ ->
          []
      end
    end)
    |> Enum.max_by(&DateTime.to_unix/1, fn -> nil end)
  end

  defp real_directory?(path) do
    case File.lstat(path) do
      {:ok, %{type: :directory}} -> true
      _ -> false
    end
  end

  defp size(path) do
    (Path.wildcard(Path.join(path, "**"), match_dot: true) ++ [path])
    |> Enum.reduce(0, fn entry, acc ->
      case File.lstat(entry) do
        {:ok, %{type: :regular, size: bytes}} -> acc + bytes
        _ -> acc
      end
    end)
  end
end
