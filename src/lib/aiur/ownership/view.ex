defmodule Aiur.Ownership.View do
  @moduledoc """
  Daemon-local read model of GitHub ownership refs. A complete listing is the
  only evidence that an absent ref is unowned. Reads make no tracker calls.
  """

  use GenServer

  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.Ownership.Record

  @table :aiur_ownership_view
  @type observation :: {:owner, %{gateway_id: String.t(), daemon_key: String.t(), epoch: pos_integer()}} | :unowned | :released | :unknown
  @type snapshot :: [{String.t(), Record.t() | :unknown}]

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts), do: GenServer.start_link(__MODULE__, opts, name: __MODULE__)

  @impl true
  def init(_opts), do: {:ok, :ets.new(@table, [:named_table, :protected, read_concurrency: true])}

  @doc "Looks up an `owner/repo#N` or `owner/repo#pr-N` key."
  @spec lookup(String.t()) :: observation()
  def lookup(key) do
    with [repo, ticket] when ticket != "" <- String.split(key, "#", parts: 2),
         repo = String.downcase(repo),
         {:ok, generation} <- fresh_generation(repo) do
      result = lookup_entry(repo, ticket, generation)
      # A replacement could have published between the two reads.
      if fresh_generation(repo) == {:ok, generation}, do: result, else: :unknown
    else
      _ -> :unknown
    end
  end

  @doc "Whether the configured repository has a fresh, complete listing."
  @spec ready?() :: boolean()
  def ready?, do: match?({:ok, _}, fresh_generation(GitHubConfig.repo()))

  @doc "Records direct evidence for one ticket without extending the listing's freshness."
  @spec put(String.t(), Record.t(), DateTime.t()) :: :ok
  def put(key, %Record{} = record, observed_at) do
    case String.split(key, "#", parts: 2) do
      [repo, ticket] -> write({:put, String.downcase(repo), ticket, project(record, repo, ticket), timestamp(observed_at)})
      _ -> :ok
    end
  end

  @doc "Replaces a complete listing supplied as repository-qualified ticket keys."
  @spec replace_all(snapshot(), DateTime.t()) :: :ok
  def replace_all([], observed_at), do: replace_all(GitHubConfig.repo(), [], observed_at)

  def replace_all(entries, observed_at) do
    entries = for {key, record} <- entries, [repo, ticket] <- [String.split(key, "#", parts: 2)], do: {String.downcase(repo), {ticket, record}}

    entries
    |> Enum.group_by(&elem(&1, 0), &elem(&1, 1))
    |> Enum.each(fn {repo, rows} -> replace_all(repo, rows, observed_at) end)
  end

  @doc "Publishes a complete listing or invalidates a repository after a failed listing."
  @spec replace_all(String.t() | nil, snapshot() | :unknown, DateTime.t()) :: :ok
  def replace_all(nil, _entries, _observed_at), do: :ok

  def replace_all(repo, entries, observed_at) do
    max_age = Aiur.PollCadence.stale_after_ms(3, class: :dispatch)
    write({:replace, String.downcase(repo), entries, timestamp(observed_at), max_age * 1_000})
  end

  defp write(message) do
    case Process.whereis(__MODULE__) do
      nil -> :ok
      pid -> GenServer.call(pid, message)
    end
  catch
    :exit, {:noproc, _} -> :ok
    :exit, {:shutdown, _} -> :ok
    :exit, {:timeout, _} -> :ok
  end

  @impl true
  def handle_call({:put, repo, ticket, result, at}, _from, table) do
    {generation, listed_at, _} = metadata(repo)

    case entry({repo, ticket}) do
      [{_, ^generation, _, newer_at}] when newer_at > at -> :ok
      _ when is_integer(listed_at) and listed_at > at -> :ok
      _ -> :ets.insert(table, {{repo, ticket}, generation, result, at})
    end

    {:reply, :ok, table}
  end

  def handle_call({:replace, repo, entries, at, max_age}, _from, table) do
    {generation, listed_at, _} = metadata(repo)
    if is_nil(listed_at) or listed_at <= at, do: publish(table, repo, entries, generation, at, max_age)
    {:reply, :ok, table}
  end

  defp publish(table, repo, :unknown, generation, at, _max_age) do
    :ets.insert(table, {repo, generation, at, nil})
  end

  defp publish(table, repo, entries, previous, at, max_age) do
    generation = make_ref()
    listed = Map.new(entries, fn {ticket, record} -> {ticket, {project(record, repo, ticket), at}} end)
    # A direct observation started after the listing began takes precedence.
    direct = :ets.select(table, [{{{repo, :"$1"}, previous, :"$2", :"$3"}, [{:>, :"$3", at}], [{{:"$1", {{:"$2", :"$3"}}}}]}])
    rows = Enum.map(Map.merge(listed, Map.new(direct)), fn {ticket, {result, observed}} -> {{repo, ticket}, generation, result, observed} end)
    :ets.insert(table, [{repo, generation, at, at + max_age} | rows])
    :ets.match_delete(table, {{repo, :_}, previous, :_, :_})
  end

  defp project(%Record{repo: repo, ticket: ticket} = record, expected_repo, ticket) do
    if String.downcase(repo) == String.downcase(expected_repo), do: project_record(record), else: :unknown
  end

  defp project(_record, _repo, _ticket), do: :unknown

  defp project_record(%Record{state: "owned"} = record), do: {:owner, Map.take(record, [:gateway_id, :daemon_key, :epoch])}
  defp project_record(%Record{state: "released"}), do: :released
  defp project_record(_record), do: :unknown

  defp lookup_entry(repo, ticket, generation) do
    case entry({repo, ticket}) do
      [{_, ^generation, result, _}] -> result
      _ -> :unowned
    end
  end

  defp fresh_generation(repo) when is_binary(repo) do
    {generation, _at, expires} = metadata(String.downcase(repo))
    if is_integer(expires) and System.system_time(:microsecond) <= expires, do: {:ok, generation}, else: :unknown
  end

  defp fresh_generation(_repo), do: :unknown

  defp metadata(repo) do
    case entry(repo) do
      [{^repo, generation, at, expires}] -> {generation, at, expires}
      [] -> {nil, nil, nil}
    end
  end

  defp entry(key) do
    :ets.lookup(@table, key)
  rescue
    ArgumentError -> []
  end

  defp timestamp(at), do: DateTime.to_unix(at, :microsecond)
end
