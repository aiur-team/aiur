defmodule Aiur.LocalMergeQueue.Deadline do
  @moduledoc false

  alias Aiur.Project

  @spec now(keyword()) :: integer()
  def now(opts), do: Keyword.get(opts, :clock, fn -> System.monotonic_time(:millisecond) end).()

  @spec timeout(keyword(), pos_integer()) :: non_neg_integer()
  def timeout(opts, limit) do
    case Keyword.fetch(opts, :lane_deadline) do
      {:ok, deadline} -> min(remaining(deadline, opts), limit)
      :error -> limit
    end
  end

  @spec call(keyword(), (-> result)) :: result | {:error, :local_merge_lane_deadline} when result: var
  def call(opts, fun) do
    # Only wrap callbacks without candidate subprocesses. Native Git and
    # hook calls receive the remaining time so their runner kills the OS group.
    case Keyword.fetch(opts, :lane_deadline) do
      {:ok, deadline} -> bounded(remaining(deadline, opts), opts, fun)
      :error -> fun.()
    end
  end

  defp remaining(deadline, opts), do: max(deadline - now(opts), 0)

  defp bounded(0, _opts, _fun), do: {:error, :local_merge_lane_deadline}

  defp bounded(timeout, opts, fun) do
    project = Project.Context.current()
    supervisor = Keyword.get(opts, :task_supervisor, Aiur.TaskSupervisor)
    task = Task.Supervisor.async_nolink(supervisor, fn -> Project.Context.with_project(project, fun) end)

    case Task.yield(task, timeout) || Task.shutdown(task, :brutal_kill) do
      {:ok, value} -> value
      {:exit, reason} -> exit(reason)
      nil -> {:error, :local_merge_lane_deadline}
    end
  end
end
