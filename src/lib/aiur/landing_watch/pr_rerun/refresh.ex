defmodule Aiur.LandingWatch.PrRerun.Refresh do
  @moduledoc false

  alias Aiur.GitHub.{CIRecovery, Client}
  alias Aiur.LandingWatch
  alias Aiur.LandingWatch.{Journal, MergeGroupJournal, MergeGroupRunFetcher, PrRefreshSafety, PrRerun}

  @spec remedy(map(), [map()], String.t(), String.t(), keyword()) :: term()
  def remedy(observation, runs, reason, marker, opts) do
    case defer_if_refused(observation, runs, reason, opts) do
      :ok -> decide_overlap(observation, runs, reason, marker, opts)
      :deferred -> :ok
      {:error, _} = error -> error
    end
  end

  @spec apply_remedy(map(), [map()], keyword()) :: :ok | {:error, term()}
  def apply_remedy(observation, _failed, opts) do
    safety_opts =
      opts
      |> Keyword.put_new(:refresh_observation_fun, &CIRecovery.observe/2)
      |> Keyword.put_new(:base_changes_fun, &default_base_changes/3)
      |> Keyword.put_new(:update_branch_fun, &CIRecovery.update_branch/3)
      |> Keyword.put_new(:observe_refresh_fun, &CIRecovery.observe/2)

    with :ok <- PrRefreshSafety.apply(observation, safety_opts),
         {:ok, _response} <-
           safety_opts[:update_branch_fun].(observation.number, observation.head, safety_opts),
         :ok <- PrRefreshSafety.verify_updated_head(observation, safety_opts) do
      :ok
    else
      {:error, _} = error -> error
      _ -> {:error, :update_branch_unconfirmed}
    end
  end

  defp decide_overlap(observation, runs, reason, marker, opts) do
    overlap = Keyword.get(opts, :refresh_overlap, :not_checked)
    overlap = if overlap == :not_checked, do: base_overlap(observation, opts), else: overlap

    case overlap do
      :ok -> :ok
      {:ok, []} -> PrRerun.request_remedy(observation, runs, :refresh, reason, Keyword.put(opts, :refresh_overlap, {:ok, []}))
      {:ok, paths} -> route_overlap(observation, runs, paths, reason, marker, opts)
      {:error, _} = error -> error
    end
  end

  defp route_overlap(observation, runs, paths, reason, marker, opts) do
    if Keyword.get(opts, :main_ci_recovery_window) do
      route_recovery_overlap(observation, runs, paths, reason, opts)
    else
      route_regular_overlap(observation, paths, marker, opts)
    end
  end

  defp route_regular_overlap(observation, paths, marker, opts) do
    failure = %{
      name: "Base changed this PR's files",
      excerpt: "update the branch and rerun local tests at the new head (#{Enum.join(paths, ", ")})"
    }

    with :ok <- Journal.clear_rerun_pending(observation.number, observation.head, opts),
         {:ok, _} <- Journal.claim_alert(observation.number, observation.head, marker, opts),
         do: LandingWatch.rework(observation, [failure], Keyword.delete(opts, :hold_rework))
  end

  defp route_recovery_overlap(observation, runs, paths, reason, opts) do
    event =
      Regex.run(~r/base input fix event ([^; ]+)/, reason, capture: :all_but_first)
      |> List.first() || "unknown"

    marker = "base-fix-overlap-#{event}"

    failures =
      Enum.map(runs, fn run ->
        %{
          name: run["name"],
          excerpt: "base changed this PR's files: #{Enum.join(paths, ", ")}; update the branch and rerun local tests"
        }
      end)

    with :ok <- Journal.clear_rerun_pending(observation.number, observation.head, opts),
         {:ok, claim} <- Journal.claim_alert(observation.number, observation.head, marker, opts) do
      if claim == :new,
        do: LandingWatch.rework(observation, failures, Keyword.delete(opts, :hold_rework)),
        else: :ok
    end
  end

  defp defer_if_refused(observation, runs, reason, opts) do
    case preflight_refusal(observation, opts) do
      nil -> :ok
      :rerun_backoff -> :deferred
      :rerun_limit_reached -> defer_limit(observation, opts)
      :merge_group_requeue_limit_reached -> mark_refresh_pending(observation, runs, reason, opts)
      refusal when is_atom(refusal) -> {:error, refusal}
      {:error, _} = error -> error
    end
  end

  defp defer_limit(observation, opts) do
    with :ok <- Journal.clear_rerun_pending(observation.number, observation.head, opts),
         :ok <- PrRerun.alert_limit(observation, opts),
         do: :deferred
  end

  defp mark_refresh_pending(observation, runs, reason, opts) do
    case PrRerun.mark_rerun_pending(
           observation,
           runs,
           reason,
           PrRerun.now(opts),
           opts,
           :refresh,
           false
         ) do
      :ok -> :deferred
      error -> error
    end
  end

  defp preflight_refusal(observation, opts) do
    with {:ok, state} <- Journal.state(opts) do
      entry = Map.get(state, "#{observation.number}:#{observation.head}", %{})

      case Journal.rerun_refusal(entry, PrRerun.now(opts)) do
        nil -> MergeGroupJournal.requeue_refusal(state, PrRerun.now(opts))
        refusal -> refusal
      end
    end
  end

  defp base_overlap(observation, opts) do
    with {:ok, base} <- MergeGroupRunFetcher.base_branch(opts),
         {:ok, base_paths} <- base_changes(observation.head, base, opts),
         {:ok, own} when is_list(own) <-
           Keyword.get(opts, :changed_paths_fun, &Client.fetch_pull_request_changed_paths/2).(
             observation.number,
             opts
           ) do
      {:ok, Enum.filter(own, &(base_paths == :all or &1 in base_paths))}
    else
      {:error, _} = error -> error
      _ -> {:error, :refresh_overlap_unavailable}
    end
  end

  defp base_changes(head, base, opts) do
    case Keyword.get(opts, :base_changes_fun, &default_base_changes/3).(head, base, opts) do
      {:ok, %{"files" => files}} when is_list(files) and length(files) >= 300 -> {:ok, :all}
      {:ok, %{"files" => files}} when is_list(files) -> {:ok, Enum.flat_map(files, &[&1["filename"], &1["previous_filename"]])}
      {:ok, paths} when is_list(paths) -> {:ok, paths}
      {:error, _} = error -> error
      _ -> {:error, :base_compare_unavailable}
    end
  end

  defp default_base_changes(head, base, opts), do: CIRecovery.read("/compare/#{head}...#{base}", opts)
end
