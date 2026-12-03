defmodule Aiur.Gateway.Liveness do
  @moduledoc """
  Raises one `system.gateway.<peer>.offline` attention per outage of a peer gateway.

  Every 30 s the repository leader checks the shared roster when a store is configured.
  Without a store, each daemon checks its registered peers' hello endpoints directly and
  addresses attentions by registry name.
  The offline threshold is `coordination.offline_after_seconds`. Recovery closes the
  attention without a push. Hello-based recovery also suppresses alert sounds.
  """
  use GenServer

  alias Aiur.AlertFeed
  alias Aiur.Gateway.{Identity, Registry}
  alias Aiur.Instance.Roster
  alias Aiur.Machine.Settings, as: MachineSettings

  @tick_ms 30_000

  @typep peer :: String.t() | {String.t(), String.t()}

  @doc "Pure decision based on peer ages and the set of open outages."
  @spec evaluate(%{peer() => non_neg_integer()}, MapSet.t(), non_neg_integer()) :: {[tuple()], MapSet.t()}
  def evaluate(ages, alerted, threshold_ms) do
    actions =
      Enum.flat_map(ages, fn {id, age} ->
        cond do
          age > threshold_ms and not MapSet.member?(alerted, id) -> [{:alert, id, age}]
          age <= threshold_ms and MapSet.member?(alerted, id) -> [{:resolve, id}]
          true -> []
        end
      end)

    {actions, alerted}
  end

  @doc "Freshest heartbeat age per remote gateway; `nil` unless this daemon is the leader."
  @spec ages(map()) :: %{String.t() => non_neg_integer()} | nil
  def ages(%{instances: rows}) do
    own = Enum.find(rows, & &1.current?)

    if own && own.leader? == true do
      # Sibling daemons of our own gateway are not peers: a silent one is not a gateway outage.
      rows
      |> Enum.reject(&(&1.current? or is_nil(&1.gateway_id) or &1.gateway_id == own.gateway_id))
      |> Enum.group_by(& &1.gateway_id, & &1.age_ms)
      |> Map.new(fn {id, ages} -> {id, Enum.min(ages)} end)
    end
  end

  @doc "Gateway ids whose freshest heartbeat is older than `threshold_ms`; any instance may ask, leader or not."
  @spec offline_ids(map(), non_neg_integer()) :: [String.t()]
  def offline_ids(%{instances: rows}, threshold_ms) do
    rows
    |> Enum.reject(&(&1.current? or is_nil(&1.gateway_id)))
    |> Enum.group_by(& &1.gateway_id, & &1.age_ms)
    |> Enum.filter(fn {_id, ages} -> Enum.min(ages) > threshold_ms end)
    |> Enum.map(&elem(&1, 0))
    |> Enum.sort()
  end

  def offline_ids(_view, _threshold_ms), do: []

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts), do: GenServer.start_link(__MODULE__, opts, name: Keyword.get(opts, :name, __MODULE__))

  @impl true
  def init(opts) do
    send(self(), :tick)
    {:ok, %{alerted: nil, opts: opts, last_seen: %{}}}
  end

  @impl true
  def handle_info(:tick, %{opts: opts} = state) do
    Process.send_after(self(), :tick, Keyword.get(opts, :tick_ms, @tick_ms))
    {:noreply, tick(state)}
  end

  @doc false
  @spec tick(map()) :: map()
  def tick(%{opts: opts} = state), do: tick(Keyword.get(opts, :source, :store), state, opts)

  defp tick(:store, state, opts) do
    roster = Keyword.get(opts, :roster_fun, &Roster.list/0)

    with {:ok, view} <- roster.(), ages when is_map(ages) <- ages(view) do
      update_alerts(state, ages, :store, threshold_ms(opts), opts)
    else
      _ -> state
    end
  end

  defp tick(:hello, %{last_seen: last_seen} = state, opts) do
    # A background observer must not update the registry cache or audit a hand edit.
    registry = Keyword.get(opts, :registry_fun, &Registry.load/0)

    case registry.() do
      {:error, _reason} -> state
      {:ok, %{instances: instances}} -> poll_peers(instances, last_seen, state, opts)
    end
  end

  defp poll_peers(instances, last_seen, state, opts) do
    own_id = Keyword.get(opts, :identity_fun, &Identity.current/0).().gateway_id
    get = Keyword.fetch!(opts, :hello_fun)
    now = Keyword.get(opts, :now_fun, fn -> System.monotonic_time(:millisecond) end).()
    supervisor = Keyword.get(opts, :task_supervisor, Aiur.TaskSupervisor)
    threshold = threshold_ms(opts)

    targets = hello_targets(instances, own_id)

    {ages, seen} =
      supervisor
      |> Task.Supervisor.async_stream_nolink(targets, &probe_hello(&1, get), max_concurrency: 8, timeout: 5_000, on_timeout: :kill_task, zip_input_on_exit: true)
      |> Enum.reduce({%{}, %{}}, &record_hello(&1, &2, now, last_seen, threshold))

    new_peers = for {peer, _url} = target <- targets, not Map.has_key?(last_seen, target), do: peer
    alerted = MapSet.union(state.alerted || MapSet.new(), seed(new_peers, opts))
    update_alerts(%{state | last_seen: seen, alerted: alerted}, ages, :hello, threshold, opts)
  end

  defp hello_targets(instances, own_id) do
    for {name, %{"gateway_id" => id, "url" => url}} <- instances,
        id != own_id,
        {:ok, %URI{scheme: scheme, host: host}} <- [URI.new(url)],
        scheme in ["http", "https"] and host not in [nil, ""] do
      {{to_string(name), id}, url}
    end
  end

  defp probe_hello({{_name, id}, url} = target, get) do
    {target, match?({:ok, %{"gateway_id" => ^id}}, get.(url))}
  end

  defp record_hello({:exit, {target, _reason}}, acc, now, last_seen, threshold),
    do: record_hello({:ok, {target, false}}, acc, now, last_seen, threshold)

  defp record_hello({:ok, {{peer, _url} = target, alive?}}, {ages, seen}, now, last_seen, threshold) do
    seen_at = if alive?, do: now, else: Map.get(last_seen, target, now)
    age = now - seen_at
    # Only a matching reply can close an outage, including after a cold restart.
    ages = if alive? or age > threshold, do: Map.put(ages, peer, age), else: ages
    {ages, Map.put(seen, target, seen_at)}
  end

  defp update_alerts(state, ages, source, threshold, opts) do
    alerted = state.alerted || seed(Map.keys(ages), opts)
    {actions, alerted} = evaluate(ages, alerted, threshold)
    %{state | alerted: Enum.reduce(actions, alerted, &apply_action(&1, &2, source, opts))}
  end

  # A daemon restart mid-outage must not re-alert: the ledger remembers open outages.
  defp seed(ids, opts) do
    state_fun = Keyword.get(opts, :condition_state_fun, &AlertFeed.condition_state/1)
    ids |> Enum.filter(&(state_fun.(topic(&1)) == :firing)) |> MapSet.new()
  end

  defp apply_action({:alert, peer, age}, alerted, source, opts) do
    secs = div(age, 1000)

    case emit(opts).(topic(peer),
           message: "Gateway #{peer_name(peer)} silent for #{div(secs, 60)} min",
           reason: if(source == :store, do: "no heartbeat for #{secs} s", else: "no matching hello for #{secs} s"),
           needs_attention: true,
           severity: "warning",
           durable: true,
           central: true,
           exchange_payload: %{gateway_id: gateway_id(peer), silent_ms: age, source: Atom.to_string(source)}
         ) do
      :ok -> MapSet.put(alerted, peer)
      _ -> alerted
    end
  end

  defp apply_action({:resolve, peer}, alerted, source, opts) do
    case emit(opts).(topic(peer) <> ".resolved",
           message: "Gateway #{peer_name(peer)} is back",
           needs_attention: false,
           severity: "info",
           durable: true,
           sound: source == :store
         ) do
      :ok -> MapSet.delete(alerted, peer)
      _ -> alerted
    end
  end

  defp emit(opts), do: Keyword.get(opts, :emit, &Aiur.Signal.alert/2)
  defp topic({name, _id}), do: topic(String.replace(name, ".", "%2E"))
  defp topic(id), do: "system.gateway.#{id}.offline"
  defp peer_name({name, _id}), do: name
  defp peer_name(id), do: id
  defp gateway_id({_name, id}), do: id
  defp gateway_id(id), do: id

  @doc false
  @spec threshold_ms(keyword()) :: non_neg_integer()
  def threshold_ms(opts \\ []) do
    case Keyword.get(opts, :threshold_ms) do
      ms when is_integer(ms) ->
        ms

      nil ->
        case MachineSettings.get() do
          {:ok, %{coordination: %{offline_after_seconds: s}}} -> s * 1000
          _ -> 180_000
        end
    end
  end
end
