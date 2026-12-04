defmodule Aiur.Events.GithubCIPoller.CurrentPullRequestRecheck do
  @moduledoc false

  alias Aiur.GitHub.{Access, Client}

  @type pending_recheck :: {:current_pr_recheck, String.t() | integer(), pos_integer(), String.t(), [map()], map()}

  @spec resolve([term()], keyword(), function(), function()) :: [map()]
  def resolve(results, opts, complete, fail)
      when is_list(results) and is_list(opts) and is_function(complete, 6) and is_function(fail, 2) do
    pending = Enum.filter(results, &match?({:current_pr_recheck, _, _, _, _, _}, &1))

    if pending == [] do
      results
    else
      targets = Enum.map(pending, fn {:current_pr_recheck, target, _, _, _, _} -> target end)

      case fetch_current_pull_requests(targets, opts) do
        {:ok, current_by_target} -> complete_results(results, current_by_target, complete)
        {:error, reason} -> failed_results(results, reason, fail)
      end
    end
  end

  defp fetch_current_pull_requests(targets, opts) do
    Access.with_transient_retry(fn -> Client.fetch_open_pull_requests_for_branches(targets, opts) end, Access.transient_retry_opts(opts))
  end

  defp complete_results(results, current_by_target, complete) do
    Enum.map(results, fn
      {:current_pr_recheck, target, pr_number, observed_head_sha, check_runs, commit_status} ->
        case Map.get(current_by_target, to_string(target)) do
          current_pr when is_map(current_pr) -> complete.(target, pr_number, current_pr, observed_head_sha, check_runs, commit_status)
          nil -> %{target: target, decision: :pending, pending_reason: :open_pr_no_longer_visible}
        end

      result ->
        result
    end)
  end

  defp failed_results(results, reason, fail) do
    Enum.map(results, fn
      {:current_pr_recheck, target, _pr_number, _observed_head_sha, _check_runs, _commit_status} ->
        fail.(target, {:pr_recheck, reason})

      result ->
        result
    end)
  end
end
