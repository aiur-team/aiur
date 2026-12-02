defmodule Aiur.AgentRunner.DeclaredBlockers do
  @moduledoc """
  Durable record of blocker links a worker declared with `aiur_declare_blocker`.

  A worker-declared link is advisory: it neither pauses the worker nor holds
  re-dispatch until the Executor confirms it (`aiur blocker confirm`). Planned
  links (build-order promotion or humans) never enter this store and keep
  gating dispatch. Each link is `declared`, `confirmed` or `dismissed`.
  """

  require Logger

  alias Aiur.{GitHub.Config, JsonStore, Orchestrator.DispatchPolicy, Project, Project.Context, Signal}

  @file_name "declared-blockers.json"
  @advisory ["declared", "dismissed"]

  @type status :: String.t()

  @doc "Records a link after a successful `aiur_declare_blocker` admission and alerts the Executor once."
  @spec after_declare(term(), map(), term()) :: term()
  def after_declare({:ok, _} = result, issue, blocker) do
    if record(issue, blocker) == :recorded, do: alert(Map.get(issue, :identifier), blocker)
    result
  end

  def after_declare(result, _issue, _blocker), do: result

  @doc "Records a new worker-declared link, unless it is already known or a planned edge."
  @spec record(map(), term()) :: :recorded | :known | {:error, term()}
  def record(issue, blocker) do
    ticket = storage_key(Map.get(issue, :identifier))

    if is_nil(ticket) or status(Map.get(issue, :identifier), blocker) != nil or planned?(issue, blocker) do
      :known
    else
      with :ok <- put(ticket, blocker, "declared"), do: :recorded
    end
  end

  @doc "Whether a worker's dependency pause on this link should hold: a confirmed link or a planned one."
  @spec hold?(map(), term()) :: boolean()
  def hold?(issue, blocker) do
    case status(Map.get(issue, :identifier), blocker) do
      nil -> planned?(issue, blocker)
      status -> status == "confirmed"
    end
  end

  @doc "Forgets a link once `aiur_unblock` removed it."
  @spec after_unblock(term(), map(), term()) :: term()
  def after_unblock(result, issue, blocker) do
    if result == :ok or match?({:ok, _}, result), do: forget(issue, blocker)
    result
  end

  @spec forget(map(), term()) :: :ok | {:error, term()}
  def forget(issue, blocker) do
    case storage_key(Map.get(issue, :identifier)) do
      nil -> :ok
      ticket -> update(&drop(&1, ticket, key(blocker)))
    end
  end

  @spec status(term(), term()) :: status() | nil
  def status(ticket, blocker) do
    case get_in(read(), [storage_key(ticket), key(blocker)]) do
      %{"confirmed_at_ms" => _} -> "confirmed"
      status -> status
    end
  end

  @doc "Confirmed local blockers and when their hold was confirmed. Legacy records predate this run's listings."
  @spec confirmed(term()) :: %{String.t() => integer()}
  def confirmed(ticket) do
    read()
    |> Map.get(storage_key(ticket), %{})
    |> Enum.reduce(%{}, fn
      {blocker, %{"confirmed_at_ms" => at}}, acc when is_integer(at) -> Map.put(acc, blocker, at)
      {blocker, "confirmed"}, acc -> Map.put(acc, blocker, 0)
      _, acc -> acc
    end)
  end

  @doc "Unconfirmed worker-declared blockers of `ticket`; dispatch treats them as satisfied."
  @spec advisory(term()) :: MapSet.t(String.t())
  def advisory(ticket) do
    for {blocker, status} <- Map.get(read(), storage_key(ticket), %{}), status in @advisory, into: MapSet.new(), do: blocker
  end

  @doc "Whether this hydrated edge is a recorded unconfirmed declaration in the current repository."
  @spec advisory_edge?(term(), term()) :: boolean()
  def advisory_edge?(ticket, blocker) do
    key = key(Map.get(blocker, :identifier) || Map.get(blocker, :id))
    is_binary(key) and MapSet.member?(advisory(ticket), key)
  end

  @doc "Executor verdict on a declared link: `confirmed` holds it like a planned link, `dismissed` keeps it advisory and silent."
  @spec set_verdict(term(), term(), :confirm | :dismiss) :: :ok | {:error, term()}
  def set_verdict(ticket, blocker, verdict) when verdict in [:confirm, :dismiss] do
    case status(ticket, blocker) do
      nil -> {:error, :not_declared}
      _ -> put(storage_key(ticket), blocker, verdict_record(verdict))
    end
  end

  defp verdict_record(:confirm), do: %{"confirmed_at_ms" => System.system_time(:millisecond)}
  defp verdict_record(:dismiss), do: "dismissed"

  @doc "Raises the needs-attention Executor alert naming the declared link."
  @spec alert(term(), term()) :: :ok
  def alert(ticket, blocker) do
    {ticket, blocker} = {key(ticket), key(blocker)}

    _ =
      Signal.alert("ticket.#{ticket}.dependency.declared_blocker",
        issue: ticket,
        message: "##{ticket} declared ##{blocker} as a blocker; confirm to hold ##{ticket} until ##{blocker} merges",
        reason: "Advisory until confirmed: `aiur blocker confirm #{ticket} #{blocker}` pauses ##{ticket} and holds it; `aiur blocker dismiss #{ticket} #{blocker}` keeps it running.",
        needs_attention: true,
        severity: "warning"
      )

    :ok
  end

  @doc "Drops all declarations for a closed ticket in the current repository."
  @spec prune_closed(map(), MapSet.t()) :: :ok | {:error, term()}
  def prune_closed(issue, terminal_states) do
    ticket = storage_key(Map.get(issue, :identifier))

    cond do
      not DispatchPolicy.terminal_issue_state?(Map.get(issue, :state), terminal_states) -> :ok
      is_nil(ticket) -> :ok
      not Map.has_key?(read(), ticket) -> :ok
      true -> update(&Map.delete(&1, ticket))
    end
  end

  # The worker's issue carries the blocked_by edges dispatch hydrated; any of those is a planned link.
  defp planned?(issue, blocker) do
    issue
    |> Map.get(:blocked_by)
    |> List.wrap()
    |> Enum.any?(&(is_map(&1) and key(Map.get(&1, :identifier) || Map.get(&1, :id)) == key(blocker)))
  end

  defp put(ticket, blocker, status), do: update(&Map.update(&1, ticket, %{key(blocker) => status}, fn row -> Map.put(row, key(blocker), status) end))

  defp drop(links, ticket, blocker) do
    row = links |> Map.get(ticket, %{}) |> Map.delete(blocker)
    if row == %{}, do: Map.delete(links, ticket), else: Map.put(links, ticket, row)
  end

  defp update(fun) do
    with {:ok, path} <- path() do
      :global.trans({__MODULE__, path}, fn ->
        next = fun.(read())
        persist(path, next)
      end)
    end
  rescue
    error -> {:error, error}
  end

  defp read do
    case cached_read() do
      {:ok, links} -> links
      _ -> %{}
    end
  end

  # Orchestrator callers hit this once per candidate, per tick. The persistent
  # row is
  # loaded from disk on first use and every write-through refreshes it; reads
  # thereafter never perform file I/O or JSON decoding.
  defp cached_read do
    with {:ok, path} <- path() do
      case :persistent_term.get(cache_key(path), :not_loaded) do
        :not_loaded -> load(path)
        links -> {:ok, links}
      end
    end
  rescue
    error -> {:error, error}
  end

  defp load(path) do
    :global.trans({__MODULE__, path}, fn ->
      case :persistent_term.get(cache_key(path), :not_loaded) do
        :not_loaded ->
          load_from_disk(path)

        links ->
          {:ok, links}
      end
    end)
  end

  defp load_from_disk(path) do
    case JsonStore.read(path, %{}) do
      {:ok, %{} = stored} ->
        links = migrate(stored)
        if links != stored, do: migrate_store(path, links)
        :persistent_term.put(cache_key(path), links)
        {:ok, links}

      other ->
        Logger.warning("declared blocker store unreadable: #{inspect(other)}")
        other
    end
  end

  defp persist(path, links) do
    case JsonStore.write(path, encode(links)) do
      :ok ->
        :persistent_term.put(cache_key(path), links)
        :ok

      error ->
        error
    end
  end

  defp migrate_store(path, links) do
    case JsonStore.write(path, encode(links)) do
      :ok -> :ok
      error -> Logger.warning("declared blocker migration failed: #{inspect(error)}")
    end
  end

  defp cache_key(path), do: {__MODULE__, path}

  defp storage_key(ticket) do
    case key(ticket) do
      nil -> nil
      ticket -> {repo_key(), ticket}
    end
  end

  defp repo_key do
    case Context.current() do
      %Project{repo: repo} when is_binary(repo) ->
        String.downcase(repo)

      _ ->
        case Config.repo() do
          repo when is_binary(repo) -> String.downcase(repo)
          _ -> "default"
        end
    end
  end

  defp migrate(links) do
    Enum.reduce(links, %{}, fn
      {_storage_key, %{"repo" => repo, "ticket" => ticket, "blockers" => blockers}}, acc when is_binary(repo) and is_binary(ticket) ->
        Map.put(acc, {String.downcase(repo), ticket}, blockers)

      {ticket, blockers}, acc when is_binary(ticket) ->
        Map.put(acc, {repo_key(), ticket}, blockers)

      _, acc ->
        acc
    end)
  end

  defp encode(links) do
    for {{repo, ticket}, blockers} <- links, into: %{} do
      {"#{repo}##{ticket}", %{"repo" => repo, "ticket" => ticket, "blockers" => blockers}}
    end
  end

  defp path do
    case Application.get_env(:aiur, :declared_blockers_path) do
      path when is_binary(path) and path != "" -> {:ok, path}
      _ -> with {:ok, root} <- Aiur.Project.state_dir(), do: {:ok, Path.join(root, @file_name)}
    end
  end

  defp key(nil), do: nil
  defp key(value), do: value |> to_string() |> String.trim_leading("#")
end
