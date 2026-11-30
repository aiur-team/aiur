defmodule Aiur.GitHub.OpenIssueSnapshot do
  @moduledoc """
  The open issue numbers, labels and update times from the latest complete listing.

  The candidate poll lists `issues?state=open` unfiltered on every tick, so each
  successful, fully paginated listing names every open issue in the tracker
  repository. An issue that the store still holds as open but that this set no
  longer names has closed on GitHub. `Aiur.GitHub.BoundedBlockedBy` uses that as
  its close signal, so a blocker closed by any route (a PR closing several
  tickets, a manual close, a lost webhook) releases its dependents on the next
  pass instead of when its `:issue` record ages out (#2714).

  Number snapshots retain their completion time. Label observations retain the
  listing start time so an in-flight listing cannot close a ticket created later.
  Without a known listing start, label observations are unavailable.

  Only a complete listing is recorded. A failed or partial read records nothing,
  and the previous snapshot stays until it ages out. A missing snapshot only
  removes the close signal; it never releases a dependent.

  The table is owned by this module's own supervised process, started with
  the application before anything that polls. It must not belong to a writer:
  short-lived processes also list open issues, and a table owned by one of
  them would vanish with it. With no table (the process is not running), a
  write is dropped and a read answers `:none`.
  """

  use GenServer

  alias Aiur.GitHub.Config
  alias Aiur.Issue
  alias Aiur.Project
  alias Aiur.Project.Table
  alias Aiur.RunHealthPolicy

  @table __MODULE__

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, Project.carry(opts), name: Project.via(__MODULE__))

  @impl true
  def init(opts) do
    Project.adopt(opts)
    Table.new(@table, [:public, :set, read_concurrency: true])
    {:ok, nil}
  end

  @doc "Records open issue numbers and label observations from a complete listing for `owner/repo`."
  @spec put(String.t(), String.t(), [String.t() | integer()], Aiur.Tracker.open_issue_label_map(), DateTime.t() | nil, [map()] | nil) :: :ok
  def put(owner, repo, numbers, labels_by_id \\ %{}, listed_from \\ nil, issue_rows \\ nil) when is_binary(owner) and is_binary(repo) and is_list(numbers) and is_map(labels_by_id) do
    set = MapSet.new(numbers, &to_string/1)
    key = repo_key(owner, repo)
    taken_at_ms = now_ms()
    listed_from_ms = if match?(%DateTime{}, listed_from), do: DateTime.to_unix(listed_from, :millisecond)
    revision = supply_revision(issue_rows)

    :ets.insert(Table.ref(@table), [
      {key, set, taken_at_ms},
      {{:labels, key}, labels_by_id, listed_from_ms},
      {{:rows, key}, {revision, issue_rows}, taken_at_ms},
      {{:supply_revision, key}, revision, taken_at_ms}
    ])

    if revision do
      prefix = Config.label_prefix()
      unless projected?(key, revision, prefix), do: GenServer.cast(Project.via(__MODULE__), {:project_supply, key, revision, prefix})
    end

    broadcast(taken_at_ms)
    :ok
  rescue
    # No table: the owner is not running. Dropping the snapshot only removes
    # the close signal; it never releases a dependent.
    ArgumentError -> :ok
  end

  @doc """
  The latest snapshot for `owner/repo` and when it was taken, or `:none` when
  there is no snapshot or it is older than `max_age_ms`.
  """
  @spec fetch(String.t(), String.t(), pos_integer()) :: {:ok, MapSet.t(String.t()), integer()} | :none
  def fetch(owner, repo, max_age_ms) when is_binary(owner) and is_binary(repo) do
    fetch_snapshot(repo_key(owner, repo), max_age_ms)
  end

  @doc "Returns compact issue rows from the latest complete open-issue listing."
  @spec fetch_issue_rows(String.t(), String.t(), pos_integer()) :: {:ok, [map()], integer()} | :none
  def fetch_issue_rows(owner, repo, max_age_ms) do
    case fetch_snapshot({:rows, repo_key(owner, repo)}, max_age_ms) do
      {:ok, {_revision, rows}, taken_at_ms} when is_list(rows) -> {:ok, rows, taken_at_ms}
      _ -> :none
    end
  end

  @doc "Returns the completed supply projection for the latest fresh open-issue listing."
  @spec fetch_unlabelled(String.t(), String.t(), pos_integer(), String.t()) :: {:ok, [String.t()]} | :none
  def fetch_unlabelled(owner, repo, max_age_ms, label_prefix) do
    key = repo_key(owner, repo)

    with {{revision, ^label_prefix, tickets}, _} <- lookup({:supply, key}),
         {:ok, ^revision, _} <- fetch_snapshot({:supply_revision, key}, max_age_ms) do
      {:ok, tickets}
    else
      _ -> :none
    end
  end

  @impl true
  def handle_cast({:project_supply, key, revision, label_prefix}, state) do
    with false <- projected?(key, revision, label_prefix),
         {{^revision, rows}, _} <- lookup({:rows, key}),
         {:ok, tickets} <- unlabelled_tickets(rows, label_prefix),
         {^revision, taken_at_ms} <- lookup({:supply_revision, key}) do
      :ets.insert(Table.ref(@table), {{:supply, key}, {revision, label_prefix, tickets}, taken_at_ms})
    end

    {:noreply, state}
  end

  defp projected?(key, revision, prefix), do: match?({{^revision, ^prefix, _}, _}, lookup({:supply, key}))

  defp supply_revision(nil), do: nil

  defp supply_revision(rows) do
    inputs = Enum.map(rows, &Map.take(&1, [:id, :title, :labels, :build_order_role, :sub_issues]))
    :crypto.hash(:sha256, :erlang.term_to_iovec(inputs))
  end

  defp unlabelled_tickets(listing, label_prefix) do
    epic_label = String.downcase(label_prefix <> ":epic")
    rows = for %{id: id, labels: labels} = row <- listing, not parent_issue?(row, epic_label), do: {id, labels || []}
    RunHealthPolicy.unlabelled_tickets(rows, label_prefix)
  end

  defp parent_issue?(row, epic_label) do
    "build-order" in (row.labels || []) or Issue.epic?(struct(Issue, row), epic_label) or Regex.match?(~r/(^BO:|epic:)/i, row.title || "")
  end

  @doc "Returns labels with the pre-request listing time, or `:none` if absent, stale or missing that provenance."
  @spec fetch_labels(String.t(), String.t(), pos_integer()) :: {:ok, Aiur.Tracker.open_issue_label_map(), integer()} | :none
  def fetch_labels(owner, repo, max_age_ms) when is_binary(owner) and is_binary(repo) do
    fetch_snapshot({:labels, repo_key(owner, repo)}, max_age_ms)
  end

  @doc "The build queue refresh's conditional page cache for `owner/repo`; empty when none is held."
  @spec refresh_cache(String.t(), String.t()) :: map()
  def refresh_cache(owner, repo) do
    case lookup({:refresh_cache, repo_key(owner, repo)}) do
      {cache, _} -> cache
      nil -> %{}
    end
  end

  @doc "Retains the build queue refresh's conditional page cache; dropped when the table is absent."
  @spec put_refresh_cache(String.t(), String.t(), map()) :: :ok
  def put_refresh_cache(owner, repo, cache) when is_map(cache) do
    :ets.insert(Table.ref(@table), {{:refresh_cache, repo_key(owner, repo)}, cache, 0})
    :ok
  rescue
    ArgumentError -> :ok
  end

  defp fetch_snapshot(key, max_age_ms) do
    case lookup(key) do
      {snapshot, taken_at_ms} when is_integer(taken_at_ms) -> if now_ms() - taken_at_ms <= max_age_ms, do: {:ok, snapshot, taken_at_ms}, else: :none
      _unavailable -> :none
    end
  end

  defp broadcast(taken_at_ms) do
    if Process.whereis(Aiur.PubSub) do
      Phoenix.PubSub.broadcast(Aiur.PubSub, "tracker:open_issues", {:open_issues_recorded, taken_at_ms})
    end
  end

  @doc "Removes every snapshot. For tests."
  @spec reset() :: :ok
  def reset do
    :ets.delete_all_objects(Table.ref(@table))
    :ok
  rescue
    ArgumentError -> :ok
  end

  defp lookup(key) do
    case :ets.lookup(Table.ref(@table), key) do
      [{^key, set, taken_at_ms}] -> {set, taken_at_ms}
      [] -> nil
    end
  rescue
    ArgumentError -> nil
  end

  defp repo_key(owner, repo), do: String.downcase("#{owner}/#{repo}")

  defp now_ms, do: System.system_time(:millisecond)
end
