defmodule Aiur.Events.GithubCIPoller.CurrentPullRequestRecheck do
  @moduledoc false

  alias Aiur.GitHub.{Access, Client}

  @default_max_concurrency 4

  @spec reset_deadlines([term()], pos_integer()) :: [term()]
  def reset_deadlines(results, timeout_ms) when is_list(results) and is_integer(timeout_ms) and timeout_ms > 0 do
    Enum.map(results, fn
      {:current_pr_recheck, target, pr_number, observed_head_sha, check_runs, commit_status, target_opts} ->
        target_opts = Keyword.put(target_opts, :target_deadline_ms, System.monotonic_time(:millisecond) + timeout_ms)
        {:current_pr_recheck, target, pr_number, observed_head_sha, check_runs, commit_status, target_opts}

      result ->
        result
    end)
  end

  @spec resolve([term()], keyword(), function(), function()) :: [map()]
  def resolve(results, opts, complete, fail)
      when is_list(results) and is_list(opts) and is_function(complete, 7) and is_function(fail, 2) do
    pending = Enum.filter(results, &match?({:current_pr_recheck, _, _, _, _, _, _}, &1))

    if pending == [] do
      results
    else
      resolve_pending(results, pending, opts, complete, fail)
    end
  end

  defp resolve_pending(results, pending, opts, complete, fail) do
    targets = Enum.map(pending, fn {:current_pr_recheck, target, _, _, _, _, _} -> target end)
    earliest_deadline = pending |> Enum.map(&deadline(&1)) |> Enum.min()

    case bounded_call(fn -> fetch_current_pull_requests(targets, opts) end, earliest_deadline) do
      {:ok, {:ok, current_by_target}} ->
        complete_results(results, pending, current_by_target, opts, complete, fail)

      {:ok, {:error, reason}} ->
        replace(results, pending, &fail.(target(&1), {:pr_recheck, reason}))

      {:timeout, _task} ->
        {expired, remaining_pending} = Enum.split_with(pending, &(remaining(deadline(&1)) == 0))
        results = replace(results, expired, &fail.(target(&1), {:target, {:exit, :timeout}}))
        if remaining_pending == [], do: results, else: resolve_pending(results, remaining_pending, opts, complete, fail)

      {:exit, reason} ->
        replace(results, pending, &fail.(target(&1), {:pr_recheck, reason}))
    end
  end

  defp complete_results(results, pending, current_by_target, opts, complete, fail) do
    replacements =
      complete_batches(
        Enum.chunk_every(pending, Keyword.get(opts, :max_concurrency, @default_max_concurrency)),
        current_by_target,
        opts,
        complete,
        fail
      )

    Enum.map(results, fn
      {:current_pr_recheck, target, _, _, _, _, _} -> Map.fetch!(replacements, to_string(target))
      result -> result
    end)
  end

  defp complete_batches(batches, current_by_target, opts, complete, fail) do
    Enum.reduce(batches, %{}, fn batch, completed ->
      Map.merge(completed, Map.new(complete_batch(batch, current_by_target, opts, complete, fail)))
    end)
  end

  defp complete_batch(items, current_by_target, opts, complete, fail) do
    {expired, active} = Enum.split_with(items, &(remaining(deadline(&1)) == 0))

    tasks =
      Enum.map(active, fn item ->
        task =
          start_completion_task(
            fn ->
              result = complete_one(item, current_by_target, complete)
              {System.monotonic_time(:millisecond), result}
            end,
            item,
            opts
          )

        {item, task}
      end)

    case Keyword.get(opts, :completion_batch_started) do
      callback when is_function(callback, 0) -> callback.()
      _ -> :ok
    end

    completed =
      Enum.map(tasks, fn {item, task} ->
        result =
          case await_until(task, deadline(item)) do
            {:ok, result} -> result
            {:timeout, _task} -> fail.(target(item), {:target, {:exit, :timeout}})
            {:exit, reason} -> fail.(target(item), {:target, {:exit, reason}})
          end

        {to_string(target(item)), result}
      end)

    timed_out = Enum.map(expired, &{to_string(target(&1)), fail.(target(&1), {:target, {:exit, :timeout}})})
    completed ++ timed_out
  end

  defp start_completion_task(fun, item, opts) do
    case Keyword.get(opts, :completion_task_starter) do
      starter when is_function(starter, 2) -> starter.(target(item), fun)
      _ -> start_task(fun)
    end
  end

  defp complete_one({:current_pr_recheck, target, pr_number, observed_head_sha, check_runs, commit_status, opts}, current_by_target, complete) do
    case Map.get(current_by_target, to_string(target)) do
      current_pr when is_map(current_pr) -> complete.(target, pr_number, current_pr, observed_head_sha, check_runs, commit_status, opts)
      nil -> %{target: target, decision: :pending, pending_reason: :open_pr_no_longer_visible}
    end
  end

  defp bounded_call(fun, deadline_ms) do
    task =
      start_task(fn ->
        result = fun.()
        {System.monotonic_time(:millisecond), result}
      end)

    await_until(task, deadline_ms)
  end

  defp await_until(task, deadline_ms) do
    case Task.yield(task, remaining(deadline_ms)) do
      {:ok, {finished_at, result}} when finished_at <= deadline_ms ->
        {:ok, result}

      {:ok, _late_result} ->
        {:timeout, task}

      {:exit, reason} ->
        {:exit, reason}

      nil ->
        Task.shutdown(task, :brutal_kill)
        {:timeout, task}
    end
  end

  defp start_task(fun) do
    case Process.whereis(Aiur.TaskSupervisor) do
      pid when is_pid(pid) -> Task.Supervisor.async_nolink(pid, fun)
      nil -> Task.async(fun)
    end
  end

  defp fetch_current_pull_requests(targets, opts) do
    Access.with_transient_retry(
      fn -> Client.fetch_open_pull_requests_for_branches(targets, opts) end,
      Access.transient_retry_opts(opts)
    )
  end

  defp replace(results, pending, fun) do
    replacements = Map.new(pending, &{to_string(target(&1)), fun.(&1)})

    Enum.map(results, fn
      {:current_pr_recheck, target, _, _, _, _, _} -> Map.fetch!(replacements, to_string(target))
      result -> result
    end)
  end

  defp deadline({:current_pr_recheck, _, _, _, _, _, opts}), do: Keyword.fetch!(opts, :target_deadline_ms)
  defp remaining(deadline_ms), do: max(0, deadline_ms - System.monotonic_time(:millisecond))
  defp target({:current_pr_recheck, target, _, _, _, _, _}), do: target
end
