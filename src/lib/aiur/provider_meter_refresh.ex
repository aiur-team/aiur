defmodule Aiur.ProviderMeterRefresh do
  @moduledoc """
  Decides *when* provider usage is observed.

  Observations otherwise only arrive as a side effect of agent sessions, so a
  daemon that has not run anything yet has nothing to show, and a fleet that
  has gone quiet shows values that silently stop moving.

  - **Focused surfaces watch every meter.** A surface gaining focus triggers
    an observation immediately. Polling continues for a short grace period
    after the last watcher leaves.
  - **Headroom dispatch is a watcher.** `agent.account_selection: headroom`
    ranks accounts by these readings at every claim, so the policy keeps
    polling with no surface open (#4127). An idle fleet polls Claude and checks
    whether Codex needs a recovery probe.
  - **A running fleet is a watcher of Claude.** Agents spend the Claude
    allowance whether or not a surface is open, and no agent event carries a
    consumed fraction, so under any selection mode the Claude reading is
    polled while agents run (#5747). Codex is left to the ledger its own
    sessions write.
  - **One baseline shortly after boot**, so the first surface to open shows real
    values rather than "not observed".
  - **Codex recovery also runs with zero agents.** Usage can reset outside
    Aiur. The regular tick re-probes a missing, stale, exhausted, or reset
    rate-limit reading even if no session or dashboard is open.

  The observer and clock are injected. This module owns cadence and gating only.
  """

  use GenServer

  alias Aiur.Capacity.SampleLog
  alias Aiur.{CodingAgent, Config, ProviderMeterProbe, ProviderMeterProjection}
  alias Aiur.Config.{AgentSettings, UsageCadence}

  # Matches polling.usage_interval_seconds's measured 300s default: the
  # provider usage endpoint allows roughly one request per two minutes.
  @default_interval_ms 300_000
  # Long enough after boot that the providers' own supervision tree is up,
  # short enough that an operator opening a surface early still sees values.
  @default_baseline_delay_ms 5_000
  # How long polling continues after the last watcher looks away.
  @default_grace_ms 5 * 60_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    case Keyword.get(opts, :name, __MODULE__) do
      nil -> GenServer.start_link(__MODULE__, opts)
      name -> GenServer.start_link(__MODULE__, opts, name: name)
    end
  end

  @spec child_spec(keyword()) :: Supervisor.child_spec()
  def child_spec(opts) do
    %{id: __MODULE__, start: {__MODULE__, :start_link, [opts]}, type: :worker, restart: :permanent, shutdown: 5_000}
  end

  @doc "Observe now, regardless of cadence or agent activity."
  @spec refresh_now(GenServer.server()) :: :ok
  def refresh_now(server \\ __MODULE__), do: GenServer.cast(server, :observe)

  @doc "Request a Codex probe now. An in-flight Codex probe satisfies the request."
  @spec refresh_codex(GenServer.server()) :: :ok | {:error, :disabled}
  def refresh_codex(server \\ __MODULE__), do: GenServer.call(server, :refresh_codex)

  @doc """
  Register the calling process as a watcher with the dashboard in focus.

  Polling exists to keep a surface current, so it runs only while a surface is
  actually being looked at. The watcher is monitored: a closed tab or a crashed
  LiveView withdraws itself without needing a matching `watching_stopped/1`.
  """
  @spec watching_started(GenServer.server()) :: :ok
  def watching_started(server \\ __MODULE__), do: GenServer.cast(server, {:watching_started, self()})

  @doc """
  Withdraw the calling process as a focused watcher.

  Polling continues for a grace period afterwards rather than stopping dead, so
  glancing away and back does not cost a stale meter.
  """
  @spec watching_stopped(GenServer.server()) :: :ok
  def watching_stopped(server \\ __MODULE__), do: GenServer.cast(server, {:watching_stopped, self()})

  @impl true
  def init(opts) do
    state = %{
      observer: Keyword.get_lazy(opts, :observer, &default_observer/0),
      sampler: Keyword.get_lazy(opts, :sampler, &default_sampler/0),
      agents_running?: Keyword.get(opts, :agents_running_fun, &agents_running?/0),
      headroom?: Keyword.get(opts, :headroom_fun, &headroom_selection?/0),
      codex_view: Keyword.get(opts, :codex_view_fun, &codex_view/0),
      interval_fun: Keyword.get(opts, :interval_fun, &configured_interval_ms/0),
      now_fun: Keyword.get(opts, :now_fun, &System.monotonic_time/0),
      grace_ms: Keyword.get(opts, :grace_ms, @default_grace_ms),
      # Monitored pids of LiveViews currently focused on a surface that shows
      # meters, and when the last of them looked away.
      watchers: %{},
      last_watched_at: nil,
      baseline_done?: false,
      probe_ref: nil,
      probe_target: nil,
      pending_codex?: false
    }

    baseline_delay = Keyword.get(opts, :baseline_delay_ms, @default_baseline_delay_ms)
    if baseline_delay != :never, do: Process.send_after(self(), :baseline, baseline_delay)

    # The tick loop runs independently of the baseline: it must keep ticking
    # even when the baseline is disabled, because whether a tick *observes* is
    # the `watched?` gate's decision, not the scheduler's. Starting the loop
    # inside the baseline handler meant a caller that opted out of the baseline
    # got no loop at all.
    schedule_refresh(state)

    {:ok, state}
  end

  @impl true
  def handle_info(:baseline, state) do
    # Runs once regardless of watchers or agent activity, so the first surface
    # to open finds real values already there. The tick loop is scheduled in
    # init/1, so this must not schedule another or the two would compound.
    state = observe(state)

    {:noreply, %{state | baseline_done?: true}}
  end

  def handle_info(:refresh, state) do
    state = observe(state, refresh_target(state))

    # One capacity sample per probe interval, observed or not, so a gap reads as unknown.
    state.sampler.()
    schedule_refresh(state)

    {:noreply, state}
  end

  def handle_info({:DOWN, ref, :process, _pid, _reason}, %{probe_ref: ref} = state) do
    target = if state.pending_codex?, do: :codex
    {:noreply, observe(%{state | probe_ref: nil, probe_target: nil, pending_codex?: false}, target)}
  end

  # A watcher that closed its tab or crashed stops being one, without needing a
  # tidy goodbye it may never get to send.
  def handle_info({:DOWN, _ref, :process, pid, _reason}, state) do
    {:noreply, drop_watcher(state, pid)}
  end

  def handle_info(_message, state), do: {:noreply, state}

  @impl true
  def handle_call(:refresh_codex, _from, state) do
    if is_nil(state.codex_view.()) do
      {:reply, {:error, :disabled}, state}
    else
      {:reply, :ok, request_codex(state)}
    end
  end

  @impl true
  def handle_cast(:observe, state) do
    {:noreply, observe(state)}
  end

  def handle_cast({:watching_started, pid}, state) do
    state =
      if Map.has_key?(state.watchers, pid) do
        state
      else
        %{state | watchers: Map.put(state.watchers, pid, Process.monitor(pid))}
      end

    # Someone just looked: answer immediately rather than making them wait out
    # the interval for a number that is already stale.
    {:noreply, observe(state)}
  end

  def handle_cast({:watching_stopped, pid}, state), do: {:noreply, drop_watcher(state, pid)}

  defp drop_watcher(state, pid) do
    case Map.pop(state.watchers, pid) do
      {nil, _watchers} ->
        state

      {ref, watchers} ->
        Process.demonitor(ref, [:flush])
        # Stamp the moment the last watcher left; the grace period runs from
        # there.
        last_watched_at = if map_size(watchers) == 0, do: state.now_fun.(), else: state.last_watched_at
        %{state | watchers: watchers, last_watched_at: last_watched_at}
    end
  end

  # Poll while someone is watching, and for a grace period after the last one
  # looks away — a glance elsewhere should not cost a stale meter on return,
  # but an abandoned tab should stop costing requests.
  defp watched?(%{watchers: watchers}) when map_size(watchers) > 0, do: true
  defp watched?(%{last_watched_at: nil}), do: false

  defp watched?(state) do
    elapsed_ms = System.convert_time_unit(state.now_fun.() - state.last_watched_at, :native, :millisecond)
    elapsed_ms < state.grace_ms
  end

  defp refresh_target(state) do
    if watched?(state), do: :all, else: unwatched_target(state)
  end

  defp unwatched_target(state) do
    running? = state.agents_running?.()
    headroom? = state.headroom?.()

    if headroom? and running?, do: :all, else: usage_targets(running? or headroom?, codex_due?(state.codex_view.()))
  end

  defp usage_targets(true, true), do: [:claude, :codex]
  defp usage_targets(true, false), do: :claude
  defp usage_targets(false, true), do: :codex
  defp usage_targets(false, false), do: nil

  defp codex_due?(%{freshness: freshness}) when freshness in [:unknown, :stale], do: true

  defp codex_due?(%{windows: windows}) do
    now = DateTime.utc_now()
    Enum.any?(windows, fn {_id, window} -> rate_window_due?(window, now) end)
  end

  defp codex_due?(nil), do: false

  defp rate_window_due?(%{kind: :rate_limit, used_percent: used}, _now) when is_number(used) and used >= 100, do: true
  defp rate_window_due?(%{kind: :rate_limit, resets_at: %DateTime{} = reset}, now), do: DateTime.compare(reset, now) != :gt
  defp rate_window_due?(_window, _now), do: false

  defp codex_view do
    with {:ok, settings} <- Config.settings(),
         backends = settings |> AgentSettings.agent_backend_configs() |> CodingAgent.dispatchable_backends(),
         true <- "codex" in backends do
      ProviderMeterProjection.provider_view(:codex)
    else
      _unconfigured -> nil
    end
  end

  # The test VM's supervised refresher must not probe: a Codex probe runs the
  # active workflow's `codex.command`, which there is whichever test's fake
  # binary is configured when the boot baseline or a dashboard mount fires (#4221).
  defp default_observer do
    if Application.get_env(:aiur, :env) == :test, do: fn _target -> [] end, else: &ProviderMeterProbe.observe/1
  end

  # The sample reads the orchestrator, so it runs off this process; the test VM writes none.
  defp default_sampler do
    if Application.get_env(:aiur, :env) == :test,
      do: fn -> :ok end,
      else: fn -> Task.Supervisor.start_child(Aiur.TaskSupervisor, &SampleLog.record/0) end
  end

  defp request_codex(%{probe_target: target} = state) when target in [:all, :codex, [:claude, :codex]], do: state
  defp request_codex(%{probe_ref: ref} = state) when is_reference(ref), do: %{state | pending_codex?: true}
  defp request_codex(state), do: observe(state, :codex)

  # An observer failure must never take the scheduler down: a provider being
  # unreachable is an expected condition, and the retained observation keeps
  # displaying with its true age.
  defp observe(state, target \\ :all)

  defp observe(state, nil), do: state
  defp observe(%{probe_ref: ref} = state, _target) when is_reference(ref), do: state

  defp observe(state, target) do
    case Task.Supervisor.start_child(Aiur.TaskSupervisor, fn -> safe_observe(state.observer, target) end) do
      {:ok, pid} -> %{state | probe_ref: Process.monitor(pid), probe_target: target}
      {:error, _reason} -> state
    end
  end

  defp safe_observe(observer, target) do
    _ = observer.(target)
    :ok
  rescue
    _error -> :ok
  catch
    _kind, _reason -> :ok
  end

  defp schedule_refresh(state), do: Process.send_after(self(), :refresh, state.interval_fun.())

  # Read from config, not `HeadroomDispatch.enabled?/0`: accounting may not depend on the coding agent.
  defp headroom_selection? do
    match?({:ok, %{agent: %{account_selection: selection}}} when selection in ["headroom", "smart"], Config.settings())
  rescue
    _error -> false
  catch
    _kind, _reason -> false
  end

  defp configured_interval_ms do
    UsageCadence.poll_interval_ms()
  rescue
    _error -> @default_interval_ms
  catch
    _kind, _reason -> @default_interval_ms
  end

  defp agents_running? do
    case Aiur.Orchestrator.snapshot(Aiur.Orchestrator.server(), 5_000) do
      %{running: running} when is_list(running) -> running != []
      _other -> false
    end
  rescue
    _error -> false
  catch
    _kind, _reason -> false
  end
end
