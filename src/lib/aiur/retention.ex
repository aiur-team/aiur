defmodule Aiur.Retention do
  @moduledoc "Retention reports and recoverable quarantine operations."

  alias Aiur.{Config, PathSafety, Workspace}
  alias Aiur.Retention.{Catalog, Hook, Logs, Policy, Prewarm}
  alias Aiur.Workspace.{Ownership.Store, WipPreservation}

  @spec report(keyword()) :: {:ok, map()} | {:error, term()}
  def report(opts \\ []) do
    settings = Keyword.get(opts, :settings, Config.settings!())

    with {:ok, report} <- Catalog.report(opts),
         report <- with_auxiliary_candidates(report, settings, opts),
         {:ok, extension} <- Hook.run(settings.retention.hook, :report, policy_document(settings.retention)) do
      {:ok, Map.put(report, :extension, extension)}
    end
  end

  @spec apply(keyword()) :: {:ok, map()} | {:error, term()}
  def apply(opts \\ []) do
    settings = Keyword.get(opts, :settings, Config.settings!())
    quarantine_dir = expand_home(settings.retention.quarantine_dir)

    with {:ok, report} <- Catalog.report(opts),
         report <- with_auxiliary_candidates(report, settings, opts),
         :ok <- ensure_quarantine_outside_sources(quarantine_dir, settings.workspace.root, opts),
         {:ok, moved, skipped} <- quarantine(report.candidates, quarantine_dir, opts |> Keyword.put_new(:now, DateTime.utc_now()) |> Keyword.put(:prewarm_enabled?, settings.prewarm.enabled)),
         {:ok, purged} <- purge_expired(quarantine_dir, settings.retention.trash_days, Keyword.get(opts, :now, DateTime.utc_now())) do
      apply_hook(report, moved, skipped, purged, settings)
    end
  end

  @spec purge_expired(Path.t(), pos_integer(), DateTime.t()) :: {:ok, [Path.t()]} | {:error, term()}
  def purge_expired(directory, hold_days, now) do
    cutoff = DateTime.add(now, -hold_days * 86_400, :second)

    case File.ls(directory) do
      {:ok, entries} -> Enum.reduce_while(entries, {:ok, []}, &purge_entry(&1, &2, directory, cutoff))
      {:error, :enoent} -> {:ok, []}
      {:error, reason} -> {:error, {:quarantine_list_failed, directory, reason}}
    end
  end

  defp quarantine(candidates, directory, opts) do
    with :ok <- File.mkdir_p(directory),
         {:ok, %{type: :directory}} <- File.lstat(directory) do
      Enum.reduce_while(candidates, {:ok, [], []}, &quarantine_candidate(&1, &2, directory, opts))
    else
      {:ok, _stat} -> {:error, :quarantine_path_not_directory}
      {:error, reason} -> {:error, {:quarantine_directory_unavailable, reason}}
    end
  end

  defp purge_entry(entry, {:ok, removed}, directory, cutoff) do
    if String.starts_with?(entry, "aiur-retention-item-") do
      path = Path.join(directory, entry)

      case File.lstat(path) do
        {:ok, _stat} -> purge_by_age(path, removed, quarantine_timestamp(entry), cutoff)
        {:error, :enoent} -> {:cont, {:ok, removed}}
        {:error, reason} -> {:halt, {:error, {:quarantine_stat_failed, path, reason}}}
      end
    else
      {:cont, {:ok, removed}}
    end
  end

  defp purge_by_age(path, removed, timestamp, cutoff) when is_integer(timestamp) do
    if timestamp < DateTime.to_unix(cutoff, :millisecond) do
      case File.rm_rf(path) do
        {:ok, _} -> {:cont, {:ok, [path | removed]}}
        {:error, reason, _} -> {:halt, {:error, {:quarantine_remove_failed, path, reason}}}
      end
    else
      {:cont, {:ok, removed}}
    end
  end

  defp purge_by_age(_path, removed, _timestamp, _cutoff), do: {:cont, {:ok, removed}}

  defp quarantine_timestamp(entry) do
    case Regex.run(~r/^aiur-retention-item-(\d+)-/, entry, capture: :all_but_first) do
      [value] ->
        case Integer.parse(value) do
          {timestamp, ""} -> timestamp
          _ -> nil
        end

      _ ->
        nil
    end
  end

  defp quarantine_candidate(candidate, {:ok, moved, skipped}, directory, opts) do
    case safe_to_quarantine(candidate, opts) do
      :ok -> move_to_quarantine(candidate, moved, skipped, directory, Keyword.fetch!(opts, :now))
      {:error, reason} -> {:cont, {:ok, moved, [%{path: candidate.path, reason: inspect(reason)} | skipped]}}
    end
  end

  defp move_to_quarantine(candidate, moved, skipped, directory, now) do
    target = Path.join(directory, quarantine_name(candidate, now))

    case File.rename(candidate.path, target) do
      :ok -> {:cont, {:ok, [%{source: candidate.path, target: target, bytes: candidate.bytes} | moved], skipped}}
      {:error, reason} -> {:halt, {:error, {:quarantine_move_failed, candidate.path, reason}}}
    end
  end

  defp safe_to_quarantine(%{rule: :session_logs, path: path}, opts) do
    if Logs.safe_to_quarantine?(path, opts), do: :ok, else: {:error, :unsafe_log_directory}
  end

  defp safe_to_quarantine(%{rule: :prewarm_base, path: path}, opts) do
    if Prewarm.safe_to_quarantine?(path, opts), do: :ok, else: {:error, :unsafe_prewarm_path}
  end

  defp safe_to_quarantine(%{rule: :closed_workspace, path: path}, _opts) do
    ticket = Path.basename(path)

    with :ok <- no_live_lease(ticket),
         {:ok, false} <- WipPreservation.dirty?(path),
         :ok <- no_unpushed_commits(path),
         :ok <- PathSafety.canonicalize(path) |> canonical_result(),
         :ok <- Workspace.Layout.validate_workspace_path(path, nil) do
      :ok
    else
      {:ok, true} -> {:error, :dirty_workspace}
      {:error, reason} -> {:error, reason}
    end
  end

  defp no_live_lease(ticket) do
    case Store.get(ticket) do
      {:ok, nil} -> :ok
      {:ok, _receipt} -> {:error, :workspace_has_ownership_receipt}
      {:error, reason} -> {:error, {:ownership_state_unavailable, reason}}
    end
  end

  defp no_unpushed_commits(path) do
    case System.cmd("git", ["-C", path, "rev-list", "--all", "--reflog", "--not", "--remotes"], stderr_to_stdout: true) do
      {output, 0} when output == "" -> :ok
      {_output, 0} -> {:error, :workspace_has_unpushed_commits}
      {_output, _status} -> {:error, :workspace_git_state_unknown}
    end
  rescue
    _ -> {:error, :workspace_git_state_unknown}
  end

  defp canonical_result({:ok, _path}), do: :ok
  defp canonical_result({:error, reason}), do: {:error, reason}

  defp ensure_quarantine_outside_sources(quarantine, workspace_root, opts) do
    expanded_trash = Path.expand(quarantine)
    roots = [expand_home(workspace_root), Keyword.get(opts, :logs_root, Path.join(System.user_home!(), ".aiur/logs")), Keyword.get(opts, :prewarm_root, Config.Paths.repo_state_root())]

    if Enum.any?(roots, &inside?(expanded_trash, expand_home(&1))),
      do: {:error, :quarantine_inside_retained_data},
      else: :ok
  end

  defp inside?(path, root), do: path == root or String.starts_with?(path <> "/", root <> "/")

  defp quarantine_name(candidate, now) do
    digest = :crypto.hash(:sha256, candidate.path) |> Base.encode16(case: :lower) |> binary_part(0, 10)
    "aiur-retention-item-#{DateTime.to_unix(now, :millisecond)}-#{candidate.rule}-#{Path.basename(candidate.path)}-#{digest}"
  end

  defp expand_home("~" <> rest), do: Path.expand(System.user_home!() <> rest)
  defp expand_home(path), do: Path.expand(path)

  defp policy_document(retention), do: Map.from_struct(retention)

  defp apply_hook(report, moved, skipped, purged, settings) do
    case Hook.run(settings.retention.hook, :apply, policy_document(settings.retention)) do
      {:ok, extension} ->
        {:ok, report |> Map.put(:quarantined, moved) |> Map.put(:skipped, skipped) |> Map.put(:permanently_removed, purged) |> Map.put(:extension, extension)}

      {:error, reason} ->
        {:error, {:retention_hook_failed_after_apply, reason, %{quarantined: moved, skipped: skipped, permanently_removed: purged}}}
    end
  end

  defp with_auxiliary_candidates(report, settings, opts) do
    now = Keyword.get(opts, :now, DateTime.utc_now())

    candidates =
      report.candidates ++
        Logs.candidates(settings.retention.log_days, now, opts) ++
        Prewarm.candidates(settings.retention.prewarm_days, now, Keyword.put(opts, :prewarm_enabled?, settings.prewarm.enabled))

    Policy.report(candidates)
  end
end
