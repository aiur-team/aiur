defmodule Aiur.Retention.ClosedTickets do
  @moduledoc false

  require Logger

  alias Aiur.GitHub.Issues
  alias Aiur.{Handoff.Protection, PathSafety, Project, TestRunState}
  alias Aiur.RecentMerge.ClosingReferences
  alias Aiur.Workspace.{Layout, Ownership, Trash}
  alias Aiur.Workspace.Ownership.LocalExitProof

  @veto_lifetime_ms :timer.minutes(5)
  @io_workers 4
  @idle_seconds 86_400

  @spec candidates(map(), keyword()) :: [map()]
  def candidates(%{tracker: %{kind: "github"}, workspace: %{root: root}}, opts) do
    # Test runs share the tracker but have their own cleanup policy.
    with :ordinary <- TestRunState.scope_root(),
         nil <- opts[:host],
         {:ok, parent} <- root |> Layout.issue_workspace_path("leaf") |> Path.dirname() |> PathSafety.canonicalize(),
         {:ok, names} <- File.ls(parent),
         tickets when tickets != [] <- Enum.filter(names, &Regex.match?(~r/\A[1-9][0-9]*\z/, &1)) do
      select(parent, tickets, opts)
    else
      _ -> []
    end
  end

  def candidates(_settings, _opts), do: []

  @spec apply([map()], keyword()) :: :ok
  def apply(candidates, opts) do
    permitted? = Keyword.get(opts, :apply_allowed?, fn -> true end)

    _last_veto =
      candidates
      |> Enum.filter(&match?(%{rule: :closed_ticket_workspace}, &1))
      |> Enum.chunk_every(@io_workers)
      |> Enum.reduce_while(nil, &apply_batch(&1, &2, permitted?, opts))

    :ok
  end

  defp apply_batch(batch, veto, permitted?, opts) do
    if permitted?.(), do: retain_batch(batch, veto, permitted?, opts), else: {:halt, nil}
  end

  defp retain_batch(batch, veto, permitted?, opts) do
    case fresh_veto(veto, Keyword.get(opts, :github_opts, [])) do
      {:ok, {protected, deadline} = veto} ->
        batch
        |> Enum.reject(&MapSet.member?(protected, &1.ticket))
        |> bounded_stream(&retain(&1, deadline, permitted?, opts))
        |> Stream.run()

        {:cont, veto}

      {:error, reason} ->
        log_unavailable(reason)
        {:halt, nil}
    end
  end

  defp fresh_veto({_, deadline} = veto, opts) do
    if System.monotonic_time(:millisecond) < deadline, do: {:ok, veto}, else: fresh_veto(nil, opts)
  end

  defp fresh_veto(nil, opts) do
    deadline = System.monotonic_time(:millisecond) + @veto_lifetime_ms

    with {:ok, open, pull_tickets} <- Issues.retention_snapshot("open", &ClosingReferences.linked_identifiers_in_text/2, opts) do
      {:ok, {MapSet.union(open, pull_tickets), deadline}}
    end
  end

  defp select(parent, tickets, opts) do
    cutoff = opts |> Keyword.get(:now, DateTime.utc_now()) |> DateTime.add(-@idle_seconds, :second) |> DateTime.to_unix(:millisecond)

    case Issues.retention_snapshot("closed", &ClosingReferences.linked_identifiers_in_text/2, Keyword.get(opts, :github_opts, [])) do
      {:ok, closed, protected} ->
        tickets
        |> Enum.filter(&(MapSet.member?(closed, &1) and not MapSet.member?(protected, &1)))
        |> bounded_stream(&candidate(parent, &1, cutoff, opts))
        |> Enum.flat_map(fn
          {:ok, %{rule: :closed_ticket_workspace} = candidate} -> [candidate]
          _ -> []
        end)

      {:error, reason} ->
        log_unavailable(reason)
        []
    end
  end

  defp candidate(parent, ticket, cutoff, opts) do
    path = Path.join(parent, ticket)

    with :ok <- Layout.validate_workspace_path(path, nil),
         {:ok, %{"bytes" => bytes, "device" => device, "inode" => inode}} <- Trash.closed_candidate(path, cutoff),
         true <- idle?(ticket, path, opts) do
      %{rule: :closed_ticket_workspace, path: path, bytes: bytes, ticket: ticket, cutoff: cutoff, device: device, inode: inode}
    end
  end

  defp retain(%{path: path, ticket: ticket} = candidate, deadline, permitted?, opts) do
    guard = fn -> move_guard(ticket, path, deadline, permitted?, opts) end
    deadline_ms = System.system_time(:millisecond) + (deadline - System.monotonic_time(:millisecond))
    Trash.retain_closed(path, ticket, guard, Map.put(candidate, :deadline_ms, deadline_ms))
  end

  defp move_guard(ticket, path, deadline, permitted?, opts) do
    cond do
      not permitted?.() -> {:skipped, :retention_stopped}
      System.monotonic_time(:millisecond) >= deadline -> {:skipped, :github_snapshot_expired}
      idle?(ticket, path, opts) -> :ok
      true -> {:skipped, :busy_workspace}
    end
  end

  defp idle?(ticket, path, opts) do
    not (Protection.protected_anywhere?(ticket) or Ownership.protected?(ticket)) and
      LocalExitProof.idle?(path, Keyword.get(opts, :list_processes, &LocalExitProof.list_processes/0))
  end

  defp bounded_stream(items, fun) do
    project = Project.Context.current()

    Task.Supervisor.async_stream_nolink(Aiur.TaskSupervisor, items, &Project.Context.with_project(project, fn -> fun.(&1) end),
      max_concurrency: @io_workers,
      timeout: :infinity,
      ordered: false
    )
  end

  defp log_unavailable(reason) do
    Logger.warning("Closed workspace retention skipped because GitHub state is unavailable: #{inspect(reason, limit: 5, printable_limit: 300)}")
  end
end
