defmodule Aiur.BuildQueue.Offload do
  @moduledoc "Runs tracker I/O in tasks so a slow tracker cannot hold the queue server past a short budget (#8814)."
  alias Aiur.BuildQueue.Settings

  @snapshot_wait_ms 200
  @read_wait_ms 400

  @doc "Reads once within `wait_ms`; a read that does not finish is killed and yields `fallback`."
  @spec read((-> result), result, non_neg_integer()) :: result when result: term()
  def read(fun, fallback, wait_ms \\ @read_wait_ms) do
    task = async(fun)

    case Task.yield(task, wait_ms) || Task.shutdown(task, :brutal_kill) do
      {:ok, result} -> result
      _ -> fallback
    end
  end

  @spec snapshot_wait_ms() :: pos_integer()
  def snapshot_wait_ms, do: @snapshot_wait_ms

  @doc "Takes one bounded open-issue listing for a caller's request; `Reconcile.observed_snapshot/1` reuses it."
  @spec with_snapshot(map()) :: map()
  def with_snapshot(%{tracker: tracker} = state) do
    max_age = Settings.observation_max_age_ms(state.settings)
    Map.put_new_lazy(state, :snapshot_read, fn -> read(fn -> tracker.open_issue_labels(max_age) end, :none, @snapshot_wait_ms) end)
  end

  @doc """
  Runs a tracker write. With a `:write_deadline` (monotonic ms) in `context`, a write
  still running at the deadline comes back as `{:detached, task}` for the owner to finish.
  """
  @spec write(map(), (-> term())) :: term()
  def write(%{write_deadline: deadline}, fun) do
    task = async(fun)

    case Task.yield(task, max(deadline - System.monotonic_time(:millisecond), 0)) do
      {:ok, result} -> result
      {:exit, reason} -> {:error, {:write_exit, reason}}
      nil -> {:detached, task}
    end
  end

  def write(_context, fun), do: fun.()

  defp async(fun) do
    project = Aiur.Project.carry([])

    Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn ->
      Aiur.Project.adopt(project)
      fun.()
    end)
  end
end
