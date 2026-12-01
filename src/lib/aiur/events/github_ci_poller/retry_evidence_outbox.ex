defmodule Aiur.Events.GithubCIPoller.RetryEvidenceOutbox do
  @moduledoc false
  require Logger

  alias Aiur.Events.GithubCIPoller.RetryEvidence
  alias Aiur.GitHub.CIRecoveryStore
  alias Aiur.{JsonStore, Project}

  @spec enqueue(String.t(), map(), keyword()) :: :ok | {:error, term()}
  def enqueue(sha, run, opts) do
    key = "#{sha}:#{run["id"]}:#{run["attempt"]}"
    row = %{"sha" => sha, "run" => run, "failures" => 0, "next_at" => 0}
    update(opts, &Map.put_new(&1, key, row))
  end

  @spec schedule(keyword()) :: :ok
  def schedule(opts) do
    if Process.whereis(Aiur.TaskSupervisor) && File.regular?(CIRecoveryStore.evidence_path(opts)) do
      scoped = Project.carry(opts)

      Task.Supervisor.start_child(Aiur.TaskSupervisor, fn ->
        Project.adopt(scoped)
        drain(scoped)
      end)
    end

    :ok
  end

  @spec drain(keyword()) :: :ok
  def drain(opts) do
    path = CIRecoveryStore.evidence_path(opts)
    :global.trans({{__MODULE__, :drain, path}, self()}, fn -> drain_pending(path, opts) end, [node()], 0)
    :ok
  end

  defp drain_pending(path, opts) do
    now = Keyword.get(opts, :ci_recovery_now, System.system_time(:second))

    case JsonStore.read(path, %{}) do
      {:ok, rows} when is_map(rows) ->
        rows
        |> Enum.filter(fn {_, row} -> is_integer(row["next_at"]) and row["next_at"] <= now end)
        |> Enum.sort_by(fn {_, row} -> row["next_at"] end)
        |> Enum.take(4)
        |> Enum.each(fn {key, row} -> deliver(key, row, now, opts) end)

      other ->
        Logger.warning("Could not read CI retry evidence outbox: #{inspect(other, limit: 5)}")
    end
  end

  defp deliver(key, row, now, opts) do
    replacement =
      case RetryEvidence.deliver(row["sha"], row["run"], opts) do
        :ok -> %{"completed_at" => now}
        {:error, reason} -> reschedule(row, now, reason)
      end

    update(opts, fn rows ->
      completed = for {id, %{"completed_at" => at}} <- rows, now - at > 86_400, do: id
      rows |> Map.drop(completed) |> Map.put(key, replacement)
    end)
  end

  defp reschedule(row, now, reason) do
    failures = row["failures"] + 1

    if failures >= 8 do
      Logger.warning("Could not publish CI retry evidence after #{failures} attempts: #{inspect(reason, limit: 5)}")
      %{"completed_at" => now}
    else
      Map.merge(row, %{"failures" => failures, "next_at" => now + 60 * Integer.pow(2, failures - 1)})
    end
  end

  defp update(opts, fun) do
    path = CIRecoveryStore.evidence_path(opts)

    :global.trans({{__MODULE__, path}, self()}, fn -> write_rows(path, fun) end)
  rescue
    error -> {:error, {:retry_evidence_outbox, Exception.message(error)}}
  end

  defp write_rows(path, fun) do
    case JsonStore.read(path, %{}) do
      {:ok, rows} when is_map(rows) ->
        updated = fun.(rows)
        if updated != rows, do: JsonStore.write!(path, updated)
        :ok

      _ ->
        {:error, :invalid_retry_evidence_outbox}
    end
  end
end
