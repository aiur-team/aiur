defmodule Aiur.Gateway.Capacity do
  @moduledoc """
  Machine-wide agent slots shared by every project's orchestrator.

  A ledger of issue ids per project, mirrored to ETS so `headroom/1` is a plain
  read on the dispatch hot path. `acquire/2` takes a slot when a worker starts;
  `sync/2` replaces a project's holders with the orchestrator's own truth each
  tick, which releases finished work. The broker monitors each holder process, so
  a crashed orchestrator returns its grants at once.

  When projects report ready work (`report_demand/2`), `acquire/2` shares slots
  by their configured effort weights. Accumulated slot time selects between
  projects, with priority breaking ties. A running agent is never stopped. A project
  that never reported (or whose report is older than its freshness window) is treated as
  asking for just this one start, so it can never hold slots back from others.

  The ceiling is `--max-agents` when given, else `capacity.max_agents` in
  `~/.aiur/machine`; unset means no machine cap. `projects[].max_agents` bounds
  one project. Every call degrades to "no limit" when the broker is not running.
  A broker that is running but too slow (a call times out at one second) fails
  closed on `acquire/2`: the grant is refused and the next poll retries, so a
  stall can never take the machine past the ceiling. `sync/2` and `snapshot/0`
  time out to a no-op and are corrected by the next tick.
  """
  use GenServer

  require Logger

  alias Aiur.AgentEnvironment.UserSlice
  alias Aiur.Gateway.Allocation
  alias Aiur.Machine.Settings

  @table :aiur_gateway_capacity
  @call_timeout 1_000
  @demand_ttl_ms 120_000

  @type project_id :: String.t()

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    case Keyword.get(opts, :name, __MODULE__) do
      nil -> GenServer.start_link(__MODULE__, opts)
      name -> GenServer.start_link(__MODULE__, opts, name: name)
    end
  end

  @doc "Slots a project may still take now: `:infinity` when nothing bounds it (no broker, unknown project)."
  @spec headroom(project_id()) :: :infinity | non_neg_integer()
  def headroom(project_id) do
    with [{_, held, max}] <- :ets.lookup(@table, project_id),
         [{:machine, total, ceiling}] <- :ets.lookup(@table, :machine) do
      [bound(ceiling, total), bound(max, held)] |> Enum.min()
    else
      _ -> :infinity
    end
  rescue
    ArgumentError -> :infinity
  end

  @doc "Takes a slot for `issue_id`; idempotent. A missing broker grants it; a slow one refuses."
  @spec acquire(project_id(), term(), String.t() | :none, boolean()) :: :ok | {:error, :machine_full | :project_full | :yielded | :broker_timeout}
  def acquire(project_id, issue_id, feature \\ :none, ordered_locally? \\ false),
    do: call({:acquire, project_id, issue_id, feature, self(), ordered_locally?}, :ok, {:error, :broker_timeout})

  @doc "Replaces the project's holders with `issue_ids`, the issues now occupying slots."
  @spec sync(project_id(), Enumerable.t()) :: :ok
  def sync(project_id, issue_ids), do: call({:sync, project_id, MapSet.new(issue_ids), self()}, :ok)

  @doc "Drops a stopped project's demand while its monitored holders finish releasing."
  @spec forget_demand(project_id()) :: :ok
  def forget_demand(project_id) do
    :ok = UserSlice.forget(project_id)
    call({:forget_demand, project_id}, :ok)
  end

  @doc """
  Records how many tickets `project_id` could start now; refreshed each poll. `ready` is a
  count, or a map of feature slug (`:none` when unlabelled) to count; `feature_order` is the
  project's `build_order.feature_order`, which ranks its features after its own priority.
  """
  @spec report_demand(project_id(), non_neg_integer() | %{(String.t() | :none) => non_neg_integer()}, [String.t()], pos_integer(), boolean() | nil, pos_integer()) :: :ok
  def report_demand(project_id, ready, feature_order \\ [], weight \\ 1, backlogged \\ nil, max_age_ms \\ @demand_ttl_ms) do
    by_feature = if is_map(ready), do: ready, else: %{none: ready}
    backlogged = if is_nil(backlogged), do: Enum.any?(by_feature, fn {_feature, count} -> count > 0 end), else: backlogged
    call({:demand, project_id, by_feature, feature_order, weight, backlogged, max_age_ms}, :ok)
  end

  @spec snapshot() :: %{ceiling: pos_integer() | nil, held: non_neg_integer(), projects: [map()]} | :unavailable
  def snapshot, do: call(:snapshot, :unavailable)

  @doc false
  @spec configure(GenServer.server(), pos_integer(), %{project_id() => non_neg_integer()}) :: :ok
  def configure(server, ceiling, priorities), do: call_on(server, {:configure, ceiling, priorities}, :ok)

  @doc false
  @spec report_to(GenServer.server(), project_id(), non_neg_integer(), pos_integer(), boolean(), pos_integer()) :: :ok
  def report_to(server, id, ready, weight, backlogged, max_age_ms),
    do: call_on(server, {:demand, id, %{none: ready}, [], weight, backlogged, max_age_ms}, :ok)

  @doc false
  @spec report_peers(GenServer.server(), map(), integer()) :: :ok
  def report_peers(server, peers, observed \\ System.unique_integer([:monotonic, :positive])), do: call_on(server, {:peers, peers, observed}, :ok)

  @doc false
  @spec sync_to(GenServer.server(), project_id(), Enumerable.t()) :: :ok
  def sync_to(server, id, issue_ids), do: call_on(server, {:sync, id, MapSet.new(issue_ids), self()}, :ok)

  @doc false
  @spec sync_all(GenServer.server(), %{project_id() => Enumerable.t()}) :: :ok
  def sync_all(server, groups), do: call_on(server, {:sync_all, groups, self()}, :ok)

  @doc false
  @spec acquire_from(GenServer.server(), project_id(), term()) :: :ok | {:error, :machine_full | :project_full | :yielded | :broker_timeout}
  def acquire_from(server, id, issue_id), do: call_on(server, {:acquire, id, issue_id, :none, self(), true}, :ok, {:error, :broker_timeout})

  # Numbers sort before atoms, so `Enum.min/1` over these picks the tighter bound.
  defp bound(nil, _held), do: :infinity
  defp bound(limit, held), do: max(limit - held, 0)

  defp call(request, fallback, on_timeout \\ nil), do: call_on(__MODULE__, request, fallback, on_timeout)

  defp call_on(server, request, fallback, on_timeout \\ nil) do
    GenServer.call(server, request, @call_timeout)
  catch
    :exit, {:timeout, _} when on_timeout != nil ->
      Logger.warning("Gateway capacity broker timed out; refusing the grant until the next poll")
      on_timeout

    :exit, reason ->
      Logger.warning("Gateway capacity broker unavailable (#{inspect(reason)}); using per-project limits")
      fallback
  end

  @impl true
  def init(opts) do
    table = if Keyword.get(opts, :private_table, false), do: :ets.new(@table, [:protected]), else: :ets.new(@table, [:named_table, :protected, read_concurrency: true])
    {ceiling, maxes, priorities} = limits(opts)
    clock = Keyword.get(opts, :clock, fn -> System.monotonic_time(:millisecond) end)
    settings = Keyword.get(opts, :settings_fn, if(Keyword.has_key?(opts, :projects), do: nil, else: &Settings.get/0))

    state = %{
      ceiling: ceiling,
      table: table,
      priorities: priorities,
      demands: %{},
      backlogs: %{},
      weights: %{},
      service: %{},
      peers: %{},
      peers_observed: 0,
      active: MapSet.new(),
      clock: clock,
      peer_refresh: Keyword.get(opts, :peer_refresh),
      peer_interval: Keyword.get(opts, :peer_interval, 5_000),
      accounted_at: clock.(),
      settings: settings,
      projects: Map.new(maxes, fn {id, max} -> {id, %{max: max, holders: MapSet.new(), features: %{}, ref: nil}} end)
    }

    publish(state)
    schedule_peers(state)
    {:ok, state}
  end

  # `:ceiling`, `:projects` (id => max) and `:priorities` exist so tests need no machine file.
  defp limits(opts) do
    if Keyword.has_key?(opts, :projects) do
      {opts[:ceiling], opts[:projects], Keyword.get(opts, :priorities, %{})}
    else
      {:ok, settings} = Settings.get()
      id = &String.downcase(&1.repo)

      {override() || settings.capacity.max_agents, Map.new(settings.projects, &{id.(&1), &1.max_agents}), Map.new(settings.projects, &{id.(&1), &1.priority})}
    end
  end

  @impl true
  def handle_call({:configure, ceiling, priorities}, _from, state) when is_integer(ceiling) and ceiling > 0 and is_map(priorities) do
    state = account(state)
    projects = Enum.reduce(Map.keys(priorities), state.projects, &Map.put_new(&2, &1, %{max: nil, holders: MapSet.new(), features: %{}, ref: nil}))
    removed = Map.keys(projects) -- Map.keys(priorities)
    state = %{state | ceiling: ceiling, priorities: priorities, projects: projects, demands: Map.drop(state.demands, removed), backlogs: Map.drop(state.backlogs, removed)}
    state = active(state, nil)
    publish(state)
    {:reply, :ok, state}
  end

  def handle_call({:acquire, id, issue_id, feature, pid, ordered_locally?}, _from, state) do
    state = state |> register(id) |> account() |> active(id)
    projects = state.projects

    case projects do
      %{^id => project} ->
        case admit(state, id, project, issue_id, feature, ordered_locally?) do
          :ok ->
            state = put_in(state.projects[id].features, Map.put(project.features, issue_id, feature))
            {:reply, :ok, put_holders(state, id, MapSet.put(project.holders, issue_id), pid)}

          error ->
            {:reply, error, state}
        end

      _ ->
        {:reply, :ok, state}
    end
  end

  def handle_call({:sync, id, issue_ids, pid}, _from, state) do
    state = state |> register(id) |> account() |> active(nil)
    projects = state.projects

    if Map.has_key?(projects, id) do
      state = update_in(state.projects[id].features, &Map.take(&1, MapSet.to_list(issue_ids)))
      {:reply, :ok, put_holders(state, id, issue_ids, pid)}
    else
      {:reply, :ok, state}
    end
  end

  def handle_call({:sync_all, groups, pid}, _from, state) when is_map(groups) do
    state = state |> account() |> active(nil)

    state =
      Enum.reduce(Map.keys(state.projects), state, fn id, acc ->
        holders = groups |> Map.get(id, []) |> MapSet.new()
        project = acc.projects[id]
        ref = project.ref || Process.monitor(pid)
        project = %{project | holders: holders, features: Map.take(project.features, MapSet.to_list(holders)), ref: ref}
        put_in(acc.projects[id], project)
      end)

    publish(state)
    {:reply, :ok, state}
  end

  def handle_call({:demand, id, by_feature, order, weight, backlogged, max_age_ms}, _from, state)
      when is_integer(weight) and weight > 0 and is_boolean(backlogged) and is_integer(max_age_ms) and max_age_ms > 0 do
    state = state |> register(id) |> account() |> active(nil)
    previous_weight = Map.get(state.weights, id, 1)
    changed = previous_weight != weight
    state = if changed, do: put_in(state.service[id], div(Map.get(state.service, id, 0) * weight, previous_weight)), else: state
    state = put_in(state.weights[id], weight)
    state = put_in(state.demands[id], {by_feature, order, state.accounted_at, max_age_ms})
    state = put_in(state.backlogs[id], {backlogged, state.accounted_at, max_age_ms})
    {:reply, :ok, active(state, nil, if(changed, do: [id], else: []))}
  end

  def handle_call({:forget_demand, id}, _from, state) do
    state = account(state)
    state = %{state | demands: Map.delete(state.demands, id), backlogs: Map.delete(state.backlogs, id)}
    {:reply, :ok, active(state, nil)}
  end

  def handle_call({:peers, peers, observed}, _from, state) when is_map(peers) do
    {:reply, :ok, update_peers(state, peers, observed)}
  end

  def handle_call(:snapshot, _from, state) do
    rows = Enum.map(state.projects, fn {id, p} -> %{id: id, held: MapSet.size(p.holders), max: p.max} end)
    {:reply, %{ceiling: state.ceiling, held: total(state), projects: rows}, state}
  end

  @impl true
  def handle_info(:refresh_peers, %{peer_refresh: refresh} = state) when is_function(refresh, 0) do
    observed = System.unique_integer([:monotonic, :positive])

    result =
      try do
        refresh.()
      rescue
        _ -> :unavailable
      catch
        :exit, _ -> :unavailable
      end

    state =
      case result do
        {:ok, peers} when is_map(peers) -> update_peers(state, peers, observed)
        _ -> state
      end

    schedule_peers(state)
    {:noreply, state}
  end

  def handle_info({:DOWN, ref, :process, _pid, _reason}, state) do
    state = account(state)
    stopped = for {id, project} <- state.projects, project.ref == ref, do: id
    projects = Map.new(state.projects, fn {id, p} -> {id, if(p.ref == ref, do: %{p | holders: MapSet.new(), features: %{}, ref: nil}, else: p)} end)
    state = %{state | projects: projects, demands: Map.drop(state.demands, stopped), backlogs: Map.drop(state.backlogs, stopped)}
    state = active(state, nil)
    publish(state)
    {:noreply, state}
  end

  defp schedule_peers(%{peer_refresh: refresh, peer_interval: interval}) when is_function(refresh, 0), do: Process.send_after(self(), :refresh_peers, interval)
  defp schedule_peers(_state), do: :ok

  defp update_peers(state, peers, observed) when observed > state.peers_observed,
    do: %{account(state) | peers: peers, peers_observed: observed}

  defp update_peers(state, _peers, _observed), do: state

  defp admit(state, project_id, %{holders: holders, max: max}, issue_id, feature, ordered_locally?) do
    cond do
      MapSet.member?(holders, issue_id) -> :ok
      max && MapSet.size(holders) >= max -> {:error, :project_full}
      state.ceiling && total(state) >= state.ceiling -> {:error, :machine_full}
      true -> priority_check(state, project_id, feature, ordered_locally?)
    end
  end

  # Would weighted allocation give this ticket's group a new start? Other projects count
  # only by their fresh reported demand; this group counts at least this ask. Groups are
  # (project, feature): priority and feature_order break ties within each share.
  # A caller that already ran ticket ordering can still yield to another
  # project. Its own feature groups must not veto the chosen ticket.
  defp priority_check(state, id, feature, ordered_locally?) do
    now = state.accounted_at
    fresh = for {p, {by_feature, _order, at, max_age}} <- state.demands, Map.has_key?(state.projects, p), now - at <= max_age, not ordered_locally? or p != id, do: {p, by_feature}

    remote = remote_running(state)
    running = Map.merge(running_by_group(state), remote, fn _group, local, other -> local + other end)
    demands = demand_groups(fresh, id, feature)
    limits = for {p, %{max: max}} <- state.projects, max, into: %{}, do: {p, max}
    capacity = if state.ceiling, do: state.ceiling + Enum.sum(Map.values(remote)), else: Enum.sum(Map.values(running)) + Enum.sum(for {_, d} <- demands, do: d.ready)
    order = [Map.keys(running), Map.keys(demands)] |> Enum.concat() |> Enum.uniq() |> Enum.sort_by(&rank(state, &1))

    if Allocation.allocate(capacity, demands, order, limits, running, state.weights, state.service)[{id, feature}], do: :ok, else: {:error, :yielded}
  end

  # ponytail: a holder adopted after a restart has no recorded feature and counts as :none.
  defp running_by_group(state) do
    for {p, project} <- state.projects, holder <- project.holders, reduce: %{} do
      acc -> Map.update(acc, {p, Map.get(project.features, holder, :none)}, 1, &(&1 + 1))
    end
  end

  # This ticket's group always asks for at least one start.
  defp demand_groups(fresh, id, feature) do
    others =
      for {p, by_feature} <- fresh, {f, ready} <- by_feature, ready > 0, p != id or f != feature, into: %{} do
        {{p, f}, %{ready: ready, promoted: 0}}
      end

    own = Enum.find_value(fresh, 0, fn {p, by_feature} -> p == id && Map.get(by_feature, feature) end)
    Map.put(others, {id, feature}, %{ready: max(own, 1), promoted: 0})
  end

  defp rank(state, {p, feature}) do
    order = with {_, o, _, _} <- state.demands[p], do: o
    order = if is_list(order), do: order, else: []
    position = if feature == :none, do: :none, else: Enum.find_index(order, &(&1 == feature)) || length(order)
    {state.priorities[p] || :infinity, p, (position == :none && 1) || 0, if(is_integer(position), do: position, else: 0), to_string(feature)}
  end

  defp account(state) do
    now = max(state.clock.(), state.accounted_at)
    elapsed = now - state.accounted_at

    service =
      Enum.reduce(state.projects, state.service, fn {id, project}, acc ->
        Map.update(acc, id, elapsed * MapSet.size(project.holders), &(&1 + elapsed * MapSet.size(project.holders)))
      end)

    service = account_peers(state.peers, service, state.accounted_at, now)
    %{state | service: service, accounted_at: now}
  end

  defp account_peers(peers, service, previous, now) do
    Enum.reduce(peers, service, fn {_peer, %{until: until, groups: groups}}, acc ->
      elapsed = max(min(now, until) - previous, 0)
      Enum.reduce(groups, acc, fn {id, count}, values -> Map.update(values, id, elapsed * count, &(&1 + elapsed * count)) end)
    end)
  end

  defp remote_running(state) do
    for {_peer, %{until: until, groups: groups}} <- state.peers,
        until >= state.accounted_at,
        {id, count} <- groups,
        reduce: %{} do
      acc -> Map.update(acc, {id, :none}, count, &(&1 + count))
    end
  end

  # A project added by gateway reload can report before the broker is restarted.
  defp register(%{settings: nil} = state, _id), do: state

  defp register(state, id) do
    with {:ok, settings} <- state.settings.(),
         entry when not is_nil(entry) <- Enum.find(settings.projects, &(String.downcase(&1.repo) == id)) do
      project = Map.get(state.projects, id, %{max: nil, holders: MapSet.new(), features: %{}, ref: nil})
      state = put_in(state.projects[id], %{project | max: entry.max_agents})
      state = put_in(state.priorities[id], entry.priority)
      publish(state)
      state
    else
      _ -> state
    end
  end

  defp active(state, extra, reset \\ []) do
    # Past the capped freshness window, even a long-polling project stops competing until it reports again.
    ids =
      for {id, {backlogged, at, max_age}} <- state.backlogs,
          state.accounted_at - at <= max_age,
          backlogged,
          Map.has_key?(state.projects, id),
          do: id

    ids = if Map.has_key?(state.projects, extra), do: [extra | ids], else: ids
    active = MapSet.new(ids)
    state = if MapSet.size(state.active) == 0 and MapSet.size(active) > 0, do: %{state | service: %{}}, else: state
    reset = MapSet.union(MapSet.difference(active, state.active), MapSet.intersection(active, MapSet.new(reset)))
    peers = MapSet.difference(active, reset)
    service = Enum.reduce(reset, state.service, &normalize(&1, &2, peers, state.weights))
    %{state | active: active, service: service}
  end

  defp normalize(id, service, peers, weights) do
    best = Enum.reduce(peers, nil, fn peer, best -> if best == nil or lower_service?(peer, best, service, weights), do: peer, else: best end)
    baseline = if best, do: div(Map.get(service, best, 0) * Map.get(weights, id, 1), Map.get(weights, best, 1)), else: 0
    Map.put(service, id, max(Map.get(service, id, 0), baseline))
  end

  defp lower_service?(a, b, service, weights) do
    Map.get(service, a, 0) * Map.get(weights, b, 1) < Map.get(service, b, 0) * Map.get(weights, a, 1)
  end

  defp put_holders(state, id, holders, pid) do
    project = state.projects[id]
    ref = project.ref || Process.monitor(pid)
    state = put_in(state.projects[id], %{project | holders: holders, ref: ref})
    publish(state)
    state
  end

  defp total(state), do: state.projects |> Map.values() |> Enum.map(&MapSet.size(&1.holders)) |> Enum.sum()

  defp publish(state) do
    :ets.insert(state.table, {:machine, total(state), state.ceiling})
    Enum.each(state.projects, fn {id, p} -> :ets.insert(state.table, {id, MapSet.size(p.holders), p.max}) end)
  end

  defp override do
    case Application.get_env(:aiur, :machine_capacity_override) do
      n when is_integer(n) and n > 0 -> n
      _ -> nil
    end
  end
end
