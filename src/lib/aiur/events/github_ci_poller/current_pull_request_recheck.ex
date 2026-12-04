defmodule Aiur.Events.GithubCIPoller.CurrentPullRequestRecheck do
  @moduledoc false

  alias Aiur.GitHub.{Access, Client}

  @default_max_concurrency 4

  @type pending_recheck ::
          {:current_pr_recheck, String.t() | integer(), pos_integer(), String.t(), [map()], map()}

  @spec resolve([term()], keyword(), function(), function()) :: [map()]
  def resolve(results, opts, complete, fail)
      when is_list(results) and is_list(opts) and is_function(complete, 6) and is_function(fail, 2) do
    pending = Enum.filter(results, &match?({:current_pr_recheck, _, _, _, _, _}, &1))

    if pending == [] do
      results
    else
      targets = Enum.map(pending, fn {:current_pr_recheck, target, _, _, _, _} -> target end)

      case fetch_current_pull_requests(targets, opts) do
        {:ok, current_by_target} -> complete_results(results, current_by_target, opts, complete, fail)
        {:error, reason} -> failed_results(results, reason, fail)
      end
    end
  end

  defp complete_results(results, current_by_target, opts, complete, fail) do
    pending = Enum.filter(results, &match?({:current_pr_recheck, _, _, _, _, _}, &1))
    remaining_timeout = max(0, Keyword.fetch!(opts, :target_deadline_ms) - System.monotonic_time(:millisecond))

    task_opts = [
      max_concurrency: Keyword.get(opts, :max_concurrency, @default_max_concurrency),
      timeout: remaining_timeout,
      on_timeout: :kill_task
    ]

    task_results =
      run_tasks(pending, task_opts, fn pending_recheck ->
        complete_one(pending_recheck, current_by_target, complete)
      end)

    replacements =
      task_results
      |> Enum.zip(pending)
      |> Enum.map(fn
        {{:ok, result}, _pending} -> result
        {{:exit, reason}, {:current_pr_recheck, target, _, _, _, _}} -> fail.(target, {:target, {:exit, reason}})
      end)
      |> Map.new(&{to_string(&1.target), &1})

    Enum.map(results, fn
      {:current_pr_recheck, target, _, _, _, _} -> Map.fetch!(replacements, to_string(target))
      result -> result
    end)
  end

  defp complete_one(
         {:current_pr_recheck, target, pr_number, observed_head_sha, check_runs, commit_status},
         current_by_target,
         complete
       ) do
    case Map.get(current_by_target, to_string(target)) do
      current_pr when is_map(current_pr) -> complete.(target, pr_number, current_pr, observed_head_sha, check_runs, commit_status)
      nil -> %{target: target, decision: :pending, pending_reason: :open_pr_no_longer_visible}
    end
  end

  defp run_tasks(items, task_opts, run_item) do
    case Process.whereis(Aiur.TaskSupervisor) do
      pid when is_pid(pid) ->
        pid
        |> Task.Supervisor.async_stream_nolink(items, run_item, task_opts)
        |> Enum.to_list()

      nil ->
        previous_trap_exit = Process.flag(:trap_exit, true)

        try do
          items
          |> Task.async_stream(run_item, task_opts)
          |> Enum.to_list()
        after
          Process.flag(:trap_exit, previous_trap_exit)
        end
    end
  end

  defp fetch_current_pull_requests(targets, opts) do
    Access.with_transient_retry(
      fn -> Client.fetch_open_pull_requests_for_branches(targets, opts) end,
      Access.transient_retry_opts(opts)
    )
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
