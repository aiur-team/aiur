defmodule Aiur.Retention.Catalog do
  @moduledoc "Builds a retention report from workspace paths and tracker facts."

  alias Aiur.{Config, Tracker}
  alias Aiur.Retention.Policy

  @max_depth 5
  @batch_size 50

  @spec report(keyword()) :: {:ok, map()} | {:error, term()}
  def report(opts \\ []) do
    settings = Keyword.get(opts, :settings, Config.settings!())
    root = Path.expand(Keyword.get(opts, :workspace_root, settings.workspace.root))

    with {:ok, paths} <- workspace_paths(root),
         {:ok, issues} <- fetch_issues(paths, opts),
         {:ok, workspaces} <- workspace_facts(paths, issues, root),
         {:ok, candidates} <-
           Policy.workspace_candidates(workspaces,
             now: Keyword.get(opts, :now, DateTime.utc_now()),
             closed_days: settings.retention.closed_workspace_days,
             newest_per_repository: settings.retention.newest_workspaces_per_repo
           ),
         candidates <- Enum.map(candidates, &Map.put(&1, :bytes, directory_bytes(&1.path))) do
      {:ok, Policy.report(candidates)}
    end
  end

  defp workspace_paths(root) do
    case File.ls(root) do
      {:ok, _entries} -> {:ok, walk(root, 0)}
      {:error, :enoent} -> {:ok, []}
      error -> error
    end
  end

  defp walk(path, depth) when depth < @max_depth do
    case File.ls(path) do
      {:ok, entries} ->
        directories = Enum.filter(entries, &directory?(Path.join(path, &1)))

        if git_metadata?(Path.join(path, ".git")),
          do: [path],
          else: Enum.flat_map(directories, &walk(Path.join(path, &1), depth + 1))

      _ ->
        []
    end
  end

  defp walk(_path, _depth), do: []

  defp directory?(path) do
    case File.lstat(path) do
      {:ok, %{type: :directory}} -> true
      _ -> false
    end
  end

  defp git_metadata?(path) do
    case File.lstat(path) do
      {:ok, %{type: type}} when type in [:directory, :regular] -> true
      _ -> false
    end
  end

  defp fetch_issues(paths, opts) do
    ids = paths |> Enum.map(&Path.basename/1) |> Enum.uniq()
    fetcher = Keyword.get(opts, :fetch_issues_fun, &Tracker.fetch_issue_states_by_ids/1)

    ids
    |> Enum.chunk_every(@batch_size)
    |> Enum.reduce_while({:ok, []}, fn batch, {:ok, acc} ->
      case fetcher.(batch) do
        {:ok, issues} when is_list(issues) -> {:cont, {:ok, acc ++ issues}}
        {:error, reason} -> {:halt, {:error, {:tracker_unavailable, reason}}}
        other -> {:halt, {:error, {:unexpected_tracker_result, other}}}
      end
    end)
  end

  defp workspace_facts(paths, issues, root) do
    ambiguous_identifiers = ambiguous_identifiers(paths, root)

    issues_by_id =
      Enum.reduce(issues, %{}, fn issue, acc ->
        acc |> Map.put(issue_identifier(issue), issue) |> Map.put(to_string(issue.id), issue)
      end)

    Enum.reduce_while(paths, {:ok, []}, fn path, {:ok, acc} ->
      identifier = Path.basename(path)

      issue = if identifier in ambiguous_identifiers, do: nil, else: Map.get(issues_by_id, identifier)

      case {issue, File.stat(path)} do
        {%{} = issue, {:ok, stat}} ->
          add_workspace_fact(issue, path, stat, root, acc)

        {nil, {:ok, stat}} ->
          # Keep untracked workspaces in the recency set, but never make them
          # deletion candidates without authoritative tracker state.
          row = %{
            path: path,
            repository: path |> Path.relative_to(root) |> Path.dirname(),
            ticket_state: "unknown",
            closed_at: nil,
            labels: [],
            modified_at: datetime_from_file_time(stat.mtime),
            bytes: 0
          }

          {:cont, {:ok, [row | acc]}}

        {_issue, {:error, reason}} ->
          {:halt, {:error, {:workspace_unreadable, path, reason}}}
      end
    end)
  end

  defp ambiguous_identifiers(paths, root) do
    paths
    |> Enum.group_by(&Path.basename/1, &(Path.relative_to(&1, root) |> Path.dirname()))
    |> Enum.flat_map(fn {identifier, repositories} -> if length(Enum.uniq(repositories)) > 1, do: [identifier], else: [] end)
  end

  defp add_workspace_fact(issue, path, stat, root, acc) do
    if is_nil(issue.state) or is_nil(issue.labels) do
      {:halt, {:error, {:incomplete_tracker_record, Path.basename(path)}}}
    else
      repo = path |> Path.relative_to(root) |> Path.dirname()

      row = %{
        path: path,
        repository: repo,
        ticket_state: normalize_state(issue.state),
        closed_at: issue.closed_at,
        labels: issue.labels,
        modified_at: datetime_from_file_time(stat.mtime),
        bytes: 0
      }

      {:cont, {:ok, [row | acc]}}
    end
  end

  defp datetime_from_file_time(value), do: value |> :calendar.datetime_to_gregorian_seconds() |> Kernel.-(62_167_219_200) |> DateTime.from_unix!()

  defp issue_identifier(%{identifier: identifier}) when is_binary(identifier), do: identifier
  defp issue_identifier(%{id: id}), do: to_string(id)

  defp normalize_state(state) when is_binary(state), do: state |> String.downcase() |> String.replace(" ", "-")
  defp normalize_state(_), do: ""

  defp directory_bytes(path) do
    case File.ls(path) do
      {:ok, entries} -> Enum.reduce(entries, 0, &(&2 + path_bytes(Path.join(path, &1))))
      _ -> 0
    end
  end

  defp path_bytes(path) do
    case File.lstat(path) do
      {:ok, %{type: :directory}} -> directory_bytes(path)
      {:ok, %{size: size}} -> size
      _ -> 0
    end
  end
end
