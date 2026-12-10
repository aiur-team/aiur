defmodule Aiur.Project.StatusRows do
  @moduledoc """
  The `projects` list of `aiur status --json`: one row per running or failed
  project. `running` is the agent count from that project's snapshot, and `null`
  (never `0`) when the project is not running or its snapshot is unavailable.
  """

  alias Aiur.Orchestrator.SnapshotStore
  alias Aiur.Project
  alias Aiur.Project.{Context, Supervisors}

  @read_timeout_ms 1_500

  @spec print() :: :ok
  def print, do: IO.puts(Jason.encode!(json()))

  @doc false
  @spec json() :: map()
  def json, do: %{observed_at: DateTime.to_iso8601(DateTime.utc_now()), projects: rows(), build: Aiur.MainLineBuild.current()}

  @spec rows() :: [map()]
  def rows do
    if Process.whereis(Supervisors), do: Enum.map(Supervisors.which_projects(), &row/1), else: []
  end

  defp row(%{id: id, repo: repo, state: :running}) do
    base = %{id: id, repo: repo, state: "running"}

    case read_snapshot(id) do
      {freshness, snapshot, metadata} when freshness in [:current, :stale] ->
        Map.merge(base, %{
          running: length(Map.get(snapshot, :running, [])),
          tickets: running_tickets(snapshot),
          queued_ticket_checks: Map.get(snapshot, :queued_ticket_checks, []),
          observed_at: metadata.observed_at,
          age_ms: metadata.age_ms,
          freshness: to_string(freshness)
        })

      {:unavailable, queue_checks} ->
        Map.merge(base, %{unavailable() | queued_ticket_checks: queue_checks})
    end
  end

  defp row(%{id: id, repo: repo, state: state}), do: Map.merge(%{id: id, repo: repo, state: to_string(state)}, unavailable())

  defp unavailable, do: %{running: nil, queued_ticket_checks: nil, observed_at: nil, age_ms: nil, freshness: "unavailable"}

  defp running_tickets(snapshot) do
    snapshot
    |> Map.get(:running, [])
    |> Enum.map(fn row -> %{identifier: row[:identifier], progress: row[:progress]} end)
  end

  # The store answers from the reader's process, so the read runs inside the project.
  defp read_snapshot(id) do
    case Project.Registry.project(id) do
      nil ->
        {:unavailable, nil}

      project ->
        Task.async(fn -> read_project_snapshot(id, project) end)
        |> Task.await(@read_timeout_ms * 2)
    end
  end

  defp read_project_snapshot(id, project) do
    Context.put(project)
    orchestrator = Project.name(Aiur.Orchestrator, id)

    case SnapshotStore.read(orchestrator, @read_timeout_ms) do
      status when status in [:snapshot_unpublished, :orchestrator_unavailable] -> {:unavailable, SnapshotStore.queue_checks(orchestrator)}
      result -> result
    end
  end
end
