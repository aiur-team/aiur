defmodule Aiur.Experiments.FreezeJobs do
  @moduledoc false
  alias Aiur.Experiments.{Evaluation, Evidence, Persistence, Reader, Snapshot}

  @spec enqueue(String.t(), String.t() | nil, String.t() | nil, map()) :: tuple()
  def enqueue(id, window, reason, state) do
    with {:ok, spec, false} <- Reader.spec(id),
         window = window || Snapshot.default_window(spec),
         true <- Map.has_key?(spec["windows"], window) do
      reason = normalize_reason(reason)
      key = {id, window}
      job = %{job_id: Evidence.hash([id, window, reason]), window: window, status: :pending}
      enqueue_job(state, key, job, reason)
    else
      {:ok, _spec, true} -> {:reply, {:error, :store_read_only}, state}
      false -> {:reply, {:error, :invalid_window}, state}
      {:error, _reason} = error -> {:reply, error, state}
    end
  end

  defp enqueue_job(state, key, job, reason) do
    case state.freeze_jobs[key] do
      %{job_id: id, status: status} = saved
      when id == job.job_id and status in [:pending, :frozen] ->
        {:reply, {:ok, saved}, state}

      _ ->
        start(state, key, job, reason)
    end
  end

  defp start(state, {id, window} = key, job, reason) do
    with nil <- state.evaluation,
         :ok <- Persistence.recover_one(id) do
      owner = self()
      report = fn progress -> send(owner, {:freeze_progress, self(), key, progress}) end
      context = Map.put(state.catalog_context, :freeze_progress, report)
      opts = [freeze_job_id: job.job_id, reason: reason, context: context]
      pending = Map.put(job, :progress, %{stage: :preparing})
      state = put_in(state.freeze_jobs[key], pending)

      Evaluation.start_async(
        state,
        pending,
        fn -> Snapshot.prepare(id, window, opts) end,
        &finish(&1, &2, key, job),
        :timer.minutes(30)
      )
    else
      {:error, _reason} = error -> {:reply, error, state}
      _running -> {:reply, {:error, :evaluation_busy}, state}
    end
  end

  @spec progress(map(), pid(), {String.t(), String.t()}, map()) :: map()
  def progress(%{evaluation: %{pid: pid}} = state, pid, key, progress) do
    case state.freeze_jobs[key] do
      %{status: :pending} = job -> put_in(state.freeze_jobs[key], Map.replace!(job, :progress, progress))
      _other -> state
    end
  end

  def progress(state, _pid, _key, _progress), do: state

  defp finish(preparation, state, key, job) do
    result =
      case preparation do
        {:ok, prepared} -> Snapshot.commit_prepared(prepared)
        error -> error
      end

    completed =
      case result do
        {:ok, snapshot} -> frozen(job, snapshot)
        {:error, reason} -> Map.merge(job, %{status: :failed, error: inspect(reason)})
      end

    put_in(state.freeze_jobs[key], completed)
  end

  @spec statuses(String.t(), map()) :: map()
  def statuses(id, jobs), do: Map.new(for {{^id, window}, job} <- jobs, do: {window, job})

  @spec with_snapshots(map(), [map()]) :: map()
  def with_snapshots(jobs, snapshots) do
    snapshots
    |> Enum.sort_by(& &1["revision"])
    |> Map.new(fn snapshot ->
      window = snapshot["window_name"]
      {window, frozen(%{job_id: snapshot["freeze_job_id"], window: window}, snapshot)}
    end)
    |> Map.merge(jobs)
  end

  defp frozen(job, snapshot),
    do:
      Map.merge(job, %{
        status: :frozen,
        revision: snapshot["revision"],
        sha256: snapshot["sha256"]
      })

  defp normalize_reason(nil), do: nil

  defp normalize_reason(reason),
    do: if(String.trim(reason) == "", do: nil, else: String.trim(reason))
end
