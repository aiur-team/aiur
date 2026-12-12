defmodule Aiur.Gateway.SnapshotCache do
  @moduledoc "Publishes local and independently refreshed peer snapshots through ETS."

  use GenServer

  alias Aiur.Gateway.{Identity, Registry, RepoSnapshot, SnapshotTransport}

  @interval 10_000
  @timeout 3_000
  @local_timeout 15_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts), do: GenServer.start_link(__MODULE__, opts, name: Keyword.get(opts, :name, __MODULE__))

  @spec local(atom()) :: map() | nil
  def local(table \\ __MODULE__) do
    demand(table)
    lookup(table, :local)
  end

  @spec gateways(atom()) :: [map()]
  def gateways(table \\ __MODULE__) do
    demand(table)

    case lookup(table, :targets) do
      nil ->
        Enum.reject([local(table)], &is_nil/1)

      targets ->
        targets
        |> Enum.map(fn {key, entry} -> lookup(table, key) || initial(key, entry) end)
        |> Enum.uniq_by(&(&1.id || {:name, &1.name}))
    end
  end

  @doc false
  @spec peers(atom()) :: [map()]
  def peers(table \\ __MODULE__) do
    (lookup(table, :targets) || [])
    |> Enum.reject(fn {key, _entry} -> key == :local end)
    |> Enum.map(fn {key, entry} -> lookup(table, key) || initial(key, entry) end)
    |> Enum.uniq_by(&(&1.id || {:name, &1.name}))
  end

  @impl true
  def init(opts) do
    table = Keyword.get(opts, :name, __MODULE__)
    :ets.new(table, [:named_table, :protected, read_concurrency: true])

    {:ok,
     %{
       table: table,
       jobs: %{},
       timer: nil,
       demand: true,
       entries: Keyword.get(opts, :entries, &entries/0),
       local: Keyword.get(opts, :local, &RepoSnapshot.build/0),
       fetch: Keyword.get(opts, :fetch, &SnapshotTransport.fetch/2),
       clock: Keyword.get(opts, :clock, fn -> System.system_time(:millisecond) end),
       interval: Keyword.get(opts, :interval, @interval),
       timeout: Keyword.get(opts, :timeout, @timeout),
       local_timeout: Keyword.get(opts, :local_timeout, @local_timeout)
     }, {:continue, :refresh}}
  end

  @impl true
  def handle_continue(:refresh, state), do: refresh(state)

  @impl true
  def handle_info(:refresh, state), do: refresh(state)

  def handle_info({ref, result}, state) when is_map_key(state.jobs, ref) do
    Process.demonitor(ref, [:flush])
    {:noreply, settle(state, ref, result)}
  end

  def handle_info({:DOWN, ref, :process, _pid, _reason}, state) when is_map_key(state.jobs, ref) do
    {:noreply, settle(state, ref, :error)}
  end

  def handle_info({:deadline, ref}, state) when is_map_key(state.jobs, ref) do
    Process.exit(state.jobs[ref].task.pid, :kill)
    Process.demonitor(ref, [:flush])
    {:noreply, settle(state, ref, :unreachable)}
  end

  # A read of a local snapshot older than one interval rebuilds it now; the reader
  # sees the previous snapshot with its age, and the next read sees the new one.
  def handle_info(:demand, state) do
    cached = lookup(state.table, :local)
    stale = is_nil(cached) or is_nil(cached.observed_at) or state.clock.() - cached.observed_at >= state.interval
    state = %{state | demand: true}
    {:noreply, if(stale, do: start_read({:local, nil}, state), else: state)}
  end

  def handle_info(_late, state), do: {:noreply, state}

  # The local snapshot is rebuilt on the timer only while a peer is registered or
  # something read the cache since the last refresh. An idle daemon with no peers
  # does not rebuild it (and scan alerts) every interval.
  defp refresh(state) do
    peers = state.entries.()
    targets = [{:local, nil} | peers]
    discard_removed(state.table, targets)
    :ets.insert(state.table, {:targets, targets})
    if state.timer, do: Process.cancel_timer(state.timer)
    reads = if peers != [] or state.demand, do: targets, else: peers
    state = %{state | timer: Process.send_after(self(), :refresh, state.interval), demand: false}
    {:noreply, Enum.reduce(reads, state, &start_read/2)}
  end

  defp demand(table) do
    case Process.whereis(table) do
      nil -> :ok
      pid -> send(pid, :demand)
    end
  end

  defp discard_removed(table, targets) do
    previous = lookup(table, :targets) || []
    for {key, _} <- previous -- targets, do: :ets.delete(table, key)
  end

  defp start_read({key, entry}, state) do
    if Enum.any?(state.jobs, fn {_ref, job} -> job.key == key end) do
      state
    else
      cached = lookup(state.table, key) || initial(key, entry)
      task = Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn -> read(key, entry, cached.etag, state) end)
      timeout = if key == :local, do: state.local_timeout, else: state.timeout
      timer = Process.send_after(self(), {:deadline, task.ref}, timeout)
      put_in(state.jobs[task.ref], %{key: key, entry: entry, cached: cached, task: task, timer: timer})
    end
  end

  defp read(:local, _entry, _etag, state) do
    snapshot = Aiur.JSONSafe.normalize(state.local.())
    body = Jason.encode!(snapshot)
    {:ok, snapshot, ~s("#{Base.encode16(:crypto.hash(:sha256, body), case: :lower)}")}
  end

  defp read(_name, entry, etag, state), do: state.fetch.(entry, etag)

  defp settle(state, ref, result) do
    {job, jobs} = Map.pop!(state.jobs, ref)
    Process.cancel_timer(job.timer)

    if {job.key, job.entry} in lookup(state.table, :targets) do
      :ets.insert(state.table, {job.key, update(job.key, job.cached, result, state.clock.())})
    end

    %{state | jobs: jobs}
  end

  # Only a connect failure or a missed deadline is "unreachable", as in
  # Aiur.Gateway.Status. A peer that answers with something unusable (wrong identity,
  # bad payload, TLS pin mismatch) is a cause-neutral "error". The local build has no
  # transport, so all its failures are "error". Keyed on :local, not the name, because
  # a registry entry may itself be called "local".
  defp update(:local, cached, failure, _now) when failure in [:error, :unreachable], do: %{cached | connectivity: "error"}
  defp update(_key, cached, result, now), do: update(cached, result, now)

  defp update(cached, {:ok, snapshot, etag}, now) do
    %{cached | snapshot: snapshot, etag: etag, id: snapshot["gateway_id"], label: snapshot["gateway_label"] || cached.label, connectivity: "online", observed_at: now}
  end

  defp update(%{snapshot: snapshot} = cached, :not_modified, now) when is_map(snapshot), do: %{cached | connectivity: "online", observed_at: now}
  defp update(cached, :refused, _now), do: %{cached | snapshot: nil, etag: nil, observed_at: nil, connectivity: "refused"}
  defp update(cached, :unreachable, _now), do: %{cached | connectivity: "unreachable"}
  defp update(cached, _failure, _now), do: %{cached | connectivity: "error"}

  defp initial(:local, _entry) do
    identity = Identity.current()
    initial("local", %{"gateway_id" => identity.gateway_id, "label" => identity.gateway_label})
  end

  defp initial(name, entry) do
    %{name: name, id: entry["gateway_id"], label: entry["label"] || name, connectivity: "unknown", snapshot: nil, etag: nil, observed_at: nil}
  end

  defp lookup(table, key) do
    case :ets.lookup(table, key) do
      [{^key, value}] -> value
      [] -> nil
    end
  rescue
    ArgumentError -> nil
  end

  defp entries do
    local_id = Identity.current().gateway_id

    case Registry.get() do
      {:ok, view} -> for {name, %{"url" => _} = entry} <- Enum.sort(view.instances), is_nil(entry["gateway_id"]) or entry["gateway_id"] != local_id, do: {name, entry}
      _ -> []
    end
  end
end
