defmodule AiurWeb.OperatorControlCenter.PayloadLoader do
  @moduledoc false

  import Phoenix.Component, only: [assign: 3]
  import Phoenix.LiveView, only: [connected?: 1]

  alias Aiur.{Commands, CurrentRunMembership, TicketActivity}
  alias Aiur.Orchestrator.SnapshotStore
  alias Aiur.PollCadence
  alias AiurWeb.{ControlCenterCache, ControlCenterPresenter, EndpointConfig}
  alias AiurWeb.OperatorControlCenter.{DecisionProvider, LoadBudget, UnitsPresenter}

  @reload_debounce_ms 50
  # Left of the cache's load timeout for the projection itself.
  @provider_budget_margin_ms 1_000
  @reload_min_interval_ms 400
  @max_reload_events 32
  # The connected join reuses the payload the static render just cached; a
  # blocking reload there kept the page unjoined for seconds (#5163).
  @join_max_age_ms 15_000
  @startup_observation_timeout_ms 600_000

  @spec load(:cached | :fresh | :join | :last_built | {:event, MapSet.t()}) :: map()
  def load(mode \\ :cached)

  def load(mode) when mode in [:cached, :fresh, :join, :last_built] do
    do_load(mode)
  end

  def load({:event, %MapSet{}} = mode), do: do_load(mode)

  defp do_load(mode) do
    providers = {providers(), provider_funs()}

    case cache_server() do
      false -> load_uncached(providers)
      server -> server |> fetch_cached(mode, providers) |> cache_payload()
    end
  end

  @spec detail(String.t() | nil) :: {:ok, map()} | {:error, term()} | :none
  def detail(nil), do: :none

  def detail(decision_id) when is_binary(decision_id) do
    {_orchestrator, decision_store, decision_metrics, _recent_merge_store, _snapshot_timeout_ms} = providers()

    DecisionProvider.detail(decision_id,
      decision_store: decision_store,
      decision_metrics: decision_metrics
    )
  end

  def detail(_decision_id), do: {:error, :not_found}

  @spec decisions(map()) :: {:ok, map()} | {:error, term()}
  def decisions(params) when is_map(params) do
    {_orchestrator, decision_store, decision_metrics, _recent_merge_store, _snapshot_timeout_ms} = providers()

    DecisionProvider.list(params,
      decision_store: decision_store,
      decision_metrics: decision_metrics
    )
  end

  def decisions(_params), do: {:error, {:invalid_query, {:params, :invalid_type}}}

  @spec mark_loaded(Phoenix.LiveView.Socket.t()) :: Phoenix.LiveView.Socket.t()
  def mark_loaded(socket) do
    socket
    |> assign(:payload_loaded_at_ms, now_ms())
    |> assign(:payload_reload_scheduled?, false)
    |> assign(:payload_reload_mode, :cached)
    |> schedule_startup_deadline()
  end

  @doc "Marks the mount payload loaded; a connected join refreshes it right after joining."
  @spec mark_joined(Phoenix.LiveView.Socket.t(), boolean()) :: Phoenix.LiveView.Socket.t()
  def mark_joined(socket, false), do: mark_loaded(socket)
  def mark_joined(socket, true), do: socket |> mark_loaded() |> schedule()

  @spec schedule(Phoenix.LiveView.Socket.t(), :cached | {:event, term()}) :: Phoenix.LiveView.Socket.t()
  def schedule(socket, mode \\ :cached)

  def schedule(%{assigns: %{payload_reload_scheduled?: true}} = socket, {:event, event_key}),
    do: assign(socket, :payload_reload_mode, merge_event_mode(socket, event_key))

  def schedule(%{assigns: %{payload_reload_scheduled?: true}} = socket, _mode), do: socket

  def schedule(socket, :cached), do: schedule_reload(socket, :cached)

  def schedule(socket, {:event, event_key}),
    do: schedule_reload(socket, initial_reload_mode({:event, event_key}))

  defp schedule_reload(socket, mode) do
    last_loaded_at_ms = Map.get(socket.assigns, :payload_loaded_at_ms, now_ms() - @reload_min_interval_ms)
    elapsed_ms = max(now_ms() - last_loaded_at_ms, 0)
    delay_ms = max(@reload_min_interval_ms - elapsed_ms + @reload_debounce_ms, @reload_debounce_ms)

    schedule_reload(delay_ms)

    socket
    |> assign(:payload_reload_scheduled?, true)
    |> assign(:payload_reload_mode, mode)
  end

  defp fetch_cached(server, {:event, %MapSet{} = events}, providers) do
    event_key = events |> MapSet.to_list() |> Enum.sort()

    ControlCenterCache.fetch_event(
      server,
      cache_key(providers),
      event_key,
      fn -> load_uncached(providers) end
    )
  end

  defp fetch_cached(server, mode, providers) do
    max_age_ms =
      case mode do
        :fresh -> 0
        :join -> @join_max_age_ms
        mode when mode in [:cached, :last_built] -> @reload_min_interval_ms
      end

    # :last_built never waits on a cold build: the Build index retries a typed :not_built (#8259).
    ControlCenterCache.fetch(
      server,
      cache_key(providers),
      max_age_ms,
      fn -> load_uncached(providers) end,
      if(mode == :last_built, do: [cold: :not_built], else: [])
    )
  end

  defp cache_payload(payload) do
    payload =
      case payload do
        %{error: {:cache_unavailable, reason}} ->
          ControlCenterPresenter.unavailable_payload()
          |> Map.put(:stale, true)
          |> Map.put(:cache_error, reason)
          |> Map.put(:retained_counts, unavailable_retained_counts())
          |> Map.merge(Map.take(payload, [:fleet_startup_pending?, :fleet_startup_timed_out?]))

        %{stale: true, stale_age_ms: age_ms, units: %{} = units} when is_integer(age_ms) ->
          units =
            units
            |> Map.put(:status, :stale)
            |> Map.put(:message, "Dashboard refresh failed; showing the last loaded units.")
            |> Map.put(:retained_age_seconds, div(max(age_ms, 0), 1_000))

          Map.put(payload, :units, units)

        _payload ->
          payload
      end

    if Map.get(payload, :fleet_startup_pending?) == true do
      payload |> UnitsPresenter.starting_catalog() |> Map.delete(:fleet_startup_pending?)
    else
      if Map.get(payload, :fleet_startup_timed_out?) == true do
        payload |> mark_fleet_unavailable() |> Map.delete(:fleet_startup_timed_out?)
      else
        Map.delete(payload, :fleet_startup_timed_out?)
      end
    end
  end

  defp mark_fleet_unavailable(payload) do
    Map.update(payload, :units, unavailable_units(), fn
      %{} = units -> Map.merge(units, %{status: :unavailable, message: Map.get(units, :message) || "Fleet data is unavailable."})
      _missing -> unavailable_units()
    end)
  end

  defp unavailable_units do
    %{status: :unavailable, message: "Fleet data is unavailable.", truncated?: false, snapshot: %{rows: [], truncated?: false}}
  end

  defp schedule_startup_deadline(socket) do
    if timer = Map.get(socket.assigns, :units_startup_timer), do: Process.cancel_timer(timer)

    if connected?(socket) and get_in(socket.assigns, [:payload, :units, :status]) == :loading do
      remaining_ms = max(@startup_observation_timeout_ms - Aiur.Boot.elapsed_ms(), 0)
      timer = Process.send_after(self(), :reload_payload, remaining_ms)
      socket |> assign(:payload_reload_mode, :fresh) |> assign(:units_startup_timer, timer)
    else
      assign(socket, :units_startup_timer, nil)
    end
  end

  defp initial_reload_mode({:event, event_key}), do: {:event, MapSet.new([event_key])}

  defp merge_event_mode(socket, event_key) do
    case Map.get(socket.assigns, :payload_reload_mode) do
      {:event, %MapSet{} = events} -> {:event, events |> MapSet.put(event_key) |> bound_reload_events()}
      _mode -> {:event, MapSet.new([event_key])}
    end
  end

  defp bound_reload_events(events) do
    events
    |> MapSet.to_list()
    |> Enum.sort(:desc)
    |> Enum.take(@max_reload_events)
    |> MapSet.new()
  end

  defp load_uncached({{orchestrator, decision_store, decision_metrics, recent_merge_store, snapshot_timeout_ms}, funs}) do
    bound = LoadBudget.bound(funs.budget_ms)

    payload =
      ControlCenterPresenter.state_payload(
        orchestrator,
        snapshot_timeout_ms,
        [
          decision_store: decision_store,
          decision_metrics: decision_metrics,
          recent_merge_store: recent_merge_store,
          bound: bound
        ]
        |> maybe_put_option(:fleet_fun, bound_option(bound, funs.fleet))
      )

    retained_counts = retained_counts(decision_store, bound)

    payload
    |> put_units_status_snapshot(orchestrator: orchestrator, timeout: snapshot_timeout_ms)
    |> Map.put(:retained_counts, retained_counts)
    |> update_in([:provider_health], &Map.put(&1, :retained_counts, retained_counts.health.status))
    |> then(fn payload -> Map.put(payload, :units, UnitsPresenter.load(payload, units_options(bound, funs))) end)
    |> Map.delete(:units_status_snapshot)
  end

  # Every provider read gets a deadline inside the cache's load timeout, so a slow
  # provider degrades its own surface instead of failing the whole load (#3937).
  # Read here, in the caller, not in the cache's load Task: test stubs are
  # scoped to the calling process and its `$callers` (#4908).
  defp provider_funs do
    %{
      budget_ms: EndpointConfig.get(:control_center_provider_budget_ms) || ControlCenterCache.load_timeout_ms() - @provider_budget_margin_ms,
      fleet: EndpointConfig.get(:units_fleet_fun),
      membership: EndpointConfig.get(:units_membership_fun) || (&CurrentRunMembership.snapshot/0),
      activity: EndpointConfig.get(:units_activity_fun) || (&TicketActivity.snapshots/0)
    }
  end

  defp bound_option(_bound, nil), do: nil
  defp bound_option(bound, fun), do: bound.(fun)

  defp put_units_status_snapshot(payload, opts) do
    orchestrator = Keyword.fetch!(opts, :orchestrator)
    timeout = Keyword.fetch!(opts, :timeout)

    case SnapshotStore.read(orchestrator, timeout) do
      {status, snapshot, freshness} when status in [:current, :stale] ->
        Map.put(payload, :units_status_snapshot, Map.put(snapshot, :snapshot_freshness, freshness))

      :snapshot_unpublished ->
        Map.put(payload, :daemon_starting?, true)

      _unavailable_or_unpublished ->
        payload
    end
  rescue
    _error -> payload
  catch
    :exit, _reason -> payload
  end

  defp providers do
    {
      EndpointConfig.get(:orchestrator) || Aiur.Orchestrator.server(),
      EndpointConfig.get(:decision_store) || Commands.default_store(),
      EndpointConfig.get(:decision_metrics) || Commands.default_metrics(),
      EndpointConfig.get(:recent_merge_store) || Aiur.RecentMergeStore,
      PollCadence.snapshot_tolerance_ms(EndpointConfig.get(:snapshot_timeout_ms) || 15_000, class: :dispatch)
    }
  end

  defp cache_key({{orchestrator, decision_store, decision_metrics, recent_merge_store, snapshot_timeout_ms}, funs}) do
    {
      funs,
      provider_identity(orchestrator),
      provider_identity(decision_store),
      provider_identity(decision_metrics),
      provider_identity(recent_merge_store),
      snapshot_timeout_ms
    }
  end

  defp units_options(bound, funs) do
    opts = [membership_fun: bound.(funs.membership), activity_fun: bound.(funs.activity)]

    maybe_put_option(opts, :startup_elapsed_ms_fun, EndpointConfig.get(:units_startup_elapsed_ms_fun))
  end

  defp maybe_put_option(opts, _key, nil), do: opts
  defp maybe_put_option(opts, key, value), do: Keyword.put(opts, key, value)

  defp provider_identity(server) do
    {server, GenServer.whereis(server) || :unavailable}
  rescue
    _error -> {server, :unavailable}
  catch
    :exit, _reason -> {server, :unavailable}
  end

  defp cache_server do
    case EndpointConfig.get(:control_center_cache) do
      false -> false
      nil -> ControlCenterCache
      server -> server
    end
  end

  defp schedule_reload(delay_ms) do
    case EndpointConfig.get(:control_center_reload_timer) do
      timer when is_function(timer, 3) -> timer.(self(), :reload_payload, delay_ms)
      _other -> Process.send_after(self(), :reload_payload, delay_ms)
    end
  end

  defp retained_counts(decision_store, bound) do
    {:ok, counts} = bound.(fn -> DecisionProvider.counts(decision_store: decision_store) end).()
    counts
  rescue
    _error -> unavailable_retained_counts()
  catch
    :exit, _reason -> unavailable_retained_counts()
  end

  defp unavailable_retained_counts do
    %{
      open: nil,
      blocking: nil,
      total: nil,
      awaiting: nil,
      awaiting_blocking: nil,
      deferred: nil,
      scope: %{kind: :retained, label: "All retained decisions"},
      health: %{
        status: :unavailable,
        partial?: true,
        reason: :retained_store_unavailable,
        label: "Command counts unavailable"
      }
    }
  end

  defp now_ms, do: System.monotonic_time(:millisecond)
end
