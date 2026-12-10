defmodule Aiur.Orchestrator.Slots do
  @moduledoc """
  Computes global dispatch capacity and issue-specific worker-host eligibility.
  """

  import Aiur.Orchestrator.PauseGuard, only: [effective_paused?: 1]

  alias Aiur.{CodingAgent, Config, Issue}
  alias Aiur.Orchestrator.{ControlLifecycle, ControlLifecycleStore, DispatchPolicy, EnvelopeResume, MachineGrant, OptimisticSlots, PressureAdmission, ResourceEnvelope, SessionCap, State}
  alias Aiur.Orchestrator.PauseResume.QueuedResumes
  alias Aiur.Orchestrator.ReservedSlots

  @spec max_concurrent_agents() :: map() | :unavailable
  def max_concurrent_agents, do: max_concurrent_agents(Aiur.Project.whereis(Aiur.Orchestrator))

  @spec max_concurrent_agents(GenServer.server(), timeout()) :: map() | :unavailable
  def max_concurrent_agents(server, timeout_ms \\ 5_000) do
    if GenServer.whereis(server) do
      GenServer.call(server, :max_concurrent_agents, timeout_ms)
    else
      :unavailable
    end
  catch
    :exit, _ -> :unavailable
  end

  @spec adjust_max_concurrent_agents(integer()) :: {:ok, map()} | {:error, term()}
  def adjust_max_concurrent_agents(delta),
    do: adjust_max_concurrent_agents(Aiur.Project.whereis(Aiur.Orchestrator), delta)

  @spec adjust_max_concurrent_agents(GenServer.server(), integer()) ::
          {:ok, map()} | {:error, term()}
  def adjust_max_concurrent_agents(server, delta) when is_integer(delta),
    do: control_api_call(server, {:adjust_max_concurrent_agents, delta})

  @spec set_max_concurrent_agents(pos_integer()) :: {:ok, map()} | {:error, term()}
  def set_max_concurrent_agents(next),
    do: set_max_concurrent_agents(Aiur.Project.whereis(Aiur.Orchestrator), next)

  @spec set_max_concurrent_agents(GenServer.server(), pos_integer()) ::
          {:ok, map()} | {:error, term()}
  def set_max_concurrent_agents(server, next) when is_integer(next) and next > 0,
    do: control_api_call(server, {:set_max_concurrent_agents, next})

  @spec max_concurrent_agents_call(State.t()) :: {:reply, map(), State.t()}
  def max_concurrent_agents_call(%State{} = state) do
    {:reply, max_concurrent_agent_status(state), state}
  end

  @spec adjust_max_concurrent_agents_call(State.t(), integer()) ::
          {:reply, {:ok, map()}, State.t()}
  def adjust_max_concurrent_agents_call(%State{} = state, delta) when is_integer(delta) do
    SessionCap.serialized(state, &apply_session_max_concurrent_agents(&1, max(max_concurrent_agent_limit(&1) + delta, 1)))
  end

  @spec set_max_concurrent_agents_call(State.t(), pos_integer()) ::
          {:reply, {:ok, map()}, State.t()}
  def set_max_concurrent_agents_call(%State{} = state, next)
      when is_integer(next) and next > 0 do
    SessionCap.serialized(state, &apply_session_max_concurrent_agents(&1, next))
  end

  @spec apply_session_max_concurrent_agents(State.t(), pos_integer()) ::
          {:reply, {:ok, map()} | {:error, term()}, State.t()}
  def apply_session_max_concurrent_agents(%State{session_max_concurrent_agents: next} = state, next) when is_integer(next) do
    {:reply, {:ok, max_concurrent_agent_status(state)}, state}
  end

  def apply_session_max_concurrent_agents(%State{} = state, next) when is_integer(next) do
    case ControlLifecycleStore.update_checked(&%{&1 | max_agents: next}) do
      :ok ->
        state = SessionCap.adopt(state, next)
        {:reply, {:ok, max_concurrent_agent_status(state)}, state}

      {:error, reason} ->
        {:reply, {:error, {:persistence_failed, reason}}, state}
    end
  end

  @spec clear_session_override(State.t(), term()) :: {:ok, State.t()} | {:error, term()}
  defdelegate clear_session_override(state, configured), to: SessionCap, as: :clear

  defp control_api_call(server, request) do
    if GenServer.whereis(server) do
      GenServer.call(server, request, 5_000)
    else
      {:error, :unavailable}
    end
  catch
    :exit, {:timeout, _} -> {:error, :timeout}
    :exit, _ -> {:error, :unavailable}
  end

  @spec slot_status(State.t()) :: %{active: non_neg_integer(), paused: non_neg_integer()}
  def slot_status(%State{} = state) do
    %{
      active: State.active_running_count(state.running),
      paused: State.paused_running_count(state.running)
    }
  end

  @spec select_worker_host(State.t(), String.t() | nil) :: String.t() | :no_worker_capacity | nil
  def select_worker_host(%State{} = state, preferred_worker_host) do
    case Config.settings!().worker.ssh_hosts do
      [] ->
        nil

      hosts ->
        available_hosts = Enum.filter(hosts, &worker_host_slots_available?(state, &1))

        cond do
          available_hosts == [] ->
            :no_worker_capacity

          preferred_worker_host_available?(preferred_worker_host, available_hosts) ->
            preferred_worker_host

          true ->
            least_loaded_worker_host(state, available_hosts)
        end
    end
  end

  @spec select_worker_host_for_issue(State.t(), Issue.t(), String.t() | nil) ::
          String.t() | :no_worker_capacity | :preferred_worker_unavailable | nil
  def select_worker_host_for_issue(%State{} = state, %Issue{} = issue, preferred_worker_host) do
    if CodingAgent.remote_worker?(CodingAgent.backend_for(issue)) do
      select_worker_host(state, preferred_worker_host)
    else
      if is_nil(preferred_worker_host), do: nil, else: :preferred_worker_unavailable
    end
  end

  @spec preferred_worker_host_available?(term(), term()) :: boolean()
  def preferred_worker_host_available?(preferred_worker_host, hosts)
      when is_binary(preferred_worker_host) and is_list(hosts) do
    preferred_worker_host != "" and preferred_worker_host in hosts
  end

  def preferred_worker_host_available?(_preferred_worker_host, _hosts), do: false

  @spec least_loaded_worker_host(State.t(), [String.t()]) :: String.t()
  def least_loaded_worker_host(%State{} = state, hosts) when is_list(hosts) do
    hosts
    |> Enum.with_index()
    |> Enum.min_by(fn {host, index} ->
      {worker_host_load(state, host, nil), index}
    end)
    |> elem(0)
  end

  @spec running_worker_host_count(term(), term()) :: non_neg_integer()
  def running_worker_host_count(running, worker_host)
      when is_map(running) and is_binary(worker_host) do
    Enum.count(running, fn
      {_issue_id, %{worker_host: ^worker_host} = entry} -> State.live_active_running_entry?(entry)
      _ -> false
    end)
  end

  @spec worker_slots_available?(State.t()) :: boolean()
  def worker_slots_available?(%State{} = state) do
    select_worker_host(state, nil) != :no_worker_capacity
  end

  @spec worker_slots_available?(State.t(), String.t() | nil) :: boolean()
  def worker_slots_available?(%State{} = state, preferred_worker_host) do
    select_worker_host(state, preferred_worker_host) != :no_worker_capacity
  end

  @spec worker_host_slots_available?(State.t(), String.t(), term()) :: boolean()
  def worker_host_slots_available?(%State{} = state, worker_host, except_id \\ nil) when is_binary(worker_host) do
    case Config.settings!().worker.max_concurrent_agents_per_host do
      limit when is_integer(limit) and limit > 0 -> worker_host_load(state, worker_host, except_id) < limit
      _ -> true
    end
  end

  defp worker_host_load(state, host, except_id) do
    running_worker_host_count(state.running, host) +
      pending_resume_count(state, except_id, &(Map.get(&1, :worker_host) == host))
  end

  # `--max-agents N` at launch lands in `:max_concurrent_agents_override`
  # (set by `Aiur.CLI`). Returns a positive integer or nil (no override).
  @spec launch_max_concurrent_agents_override() :: pos_integer() | nil
  def launch_max_concurrent_agents_override do
    case Application.get_env(:aiur, :max_concurrent_agents_override) do
      n when is_integer(n) and n > 0 -> n
      _ -> nil
    end
  end

  # `--pause` at launch lands in `:launch_globally_paused` (set by `Aiur.CLI`).
  # When true, the orchestrator cold-starts globally paused and never provisions
  # agents until the operator unpauses. Distinct from per-agent pause state.
  @spec launch_globally_paused?() :: boolean()
  def launch_globally_paused? do
    Application.get_env(:aiur, :launch_globally_paused, false) == true
  end

  @spec max_concurrent_agent_limit(State.t()) :: pos_integer()
  def max_concurrent_agent_limit(%State{} = state) do
    case SessionCap.value(state) do
      session when is_integer(session) and session > 0 ->
        if ResourceEnvelope.enabled?(state), do: min(configured_limit(state), session), else: session

      _unset ->
        configured_limit(state)
    end
  end

  defp configured_limit(%{max_concurrent_agents: n}) when is_integer(n) and n > 0, do: n
  defp configured_limit(_state), do: Config.max_concurrent_agents()

  @spec effective_concurrent_agent_limit(State.t()) :: pos_integer()
  def effective_concurrent_agent_limit(%State{} = state) do
    static_limit = max_concurrent_agent_limit(state)

    case state.effective_concurrent_agents do
      effective when is_integer(effective) and effective > 0 -> min(effective, static_limit)
      _ -> static_limit
    end
  end

  @spec max_concurrent_agent_status(State.t()) :: map()
  def max_concurrent_agent_status(%State{} = state) do
    active = active_slots(state)
    reserved_paused = State.reserved_paused_running_count(state.running)
    max = max_concurrent_agent_limit(state)
    sample = state.dispatch_capacity_sample

    Map.merge(PressureAdmission.status_sample(sample), %{
      active: active,
      paused: State.paused_running_count(state.running),
      paused_reservations: paused_reservations(state.running),
      reserved_paused: reserved_paused,
      occupied: active + reserved_paused,
      configured: state.max_concurrent_agents || Config.max_concurrent_agents(),
      max: max,
      # Resource mode clips max to the configured cap; report the operator's raw session value.
      session_max: SessionCap.value(state) || max,
      effective: effective_concurrent_agent_limit(state),
      available: available_slots(state),
      optimistic: OptimisticSlots.status(state),
      capacity_hold: state.capacity_hold,
      dispatch_cycle_stalled?: state.dispatch_cycle_stalled?,
      dispatch_cycle_started_at_ms: state.dispatch_cycle_started_at_ms,
      dispatch_cycle_stage: state.dispatch_cycle_stage,
      dispatch_hold: dispatch_hold_status(state, System.monotonic_time(:millisecond)),
      dispatch_selection_hold: state.dispatch_selection_hold,
      dispatch_selections: state.dispatch_selections,
      load_discount_reason: Map.get(sample, :load_discount_reason, :unavailable),
      load_daemon_nice: Map.get(sample, :load_daemon_nice, :unavailable),
      gate_signal: Map.get(sample, :gate_signal, :unavailable),
      load_sampled_at_ms: Map.get(sample, :load_sampled_at_ms),
      load: Map.get(sample, :load, :unavailable),
      load_threshold: Map.get(sample, :load_threshold),
      schedulers: Map.get(sample, :schedulers),
      queued_demand?: queued_dispatch_demand?(state),
      session_override?: session_limit_binding?(state, max),
      draining?: active > max
    })
    |> Map.merge(envelope_status(state, max))
  end

  defp paused_reservations(running) do
    Enum.flat_map(running, fn {_id, entry} ->
      if State.paused_running_entry?(entry) and State.reserved_paused_running_count(%{"entry" => entry}) > 0 do
        paused_reservation_time(entry)
      else
        []
      end
    end)
  end

  defp paused_reservation_time(%{paused_at: %DateTime{} = paused_at}), do: [paused_at]
  defp paused_reservation_time(_entry), do: []

  defp session_limit_binding?(state, limit) do
    is_integer(SessionCap.value(state)) and (not ResourceEnvelope.enabled?(state) or limit < configured_limit(state))
  end

  defp envelope_status(state, max) do
    case state.load_envelope_state[:resources] do
      %{binding: binding} -> %{resource_binding: binding}
      _legacy -> EnvelopeResume.status(state.load_envelope_state, effective_concurrent_agent_limit(state), max)
    end
  end

  @spec dispatch_hold_status(State.t(), integer()) :: map()
  def dispatch_hold_status(%State{} = state, now_ms) do
    case state.dispatch_hold do
      %{reason: reason, detail: detail, held_since_ms: held_since_ms} ->
        %{
          held?: true,
          reason: reason,
          detail: detail,
          held_for_seconds: max(div(now_ms - held_since_ms, 1_000), 0)
        }

      _other ->
        %{held?: false, reason: nil, detail: nil, held_for_seconds: 0}
    end
  end

  defp queued_dispatch_demand?(%State{candidate_snapshot_fresh?: false}), do: false

  defp queued_dispatch_demand?(%State{} = state) do
    DispatchPolicy.queued_dispatch_demand?(Map.values(state.last_polled_issues), state)
  end

  # Previously reserved slots become available after 30 minutes. A submitted
  # resume retains its new admission slot until the worker acknowledges it.
  @spec used_slots(State.t()) :: non_neg_integer()
  def used_slots(%State{} = state), do: used_slots(state, state.running)

  defp used_slots(state, running) do
    State.live_active_running_count(running) + pending_rework_claims(state) + State.reserved_paused_running_count(running) + pending_resume_slots(state, running)
  end

  # Active agents plus rework claims whose tracker write is still in flight.
  # A pending claim starts its worker when the write returns, without a second
  # check, so it must hold its slot from the moment it is claimed (#4683).
  @spec active_slots(State.t()) :: non_neg_integer()
  def active_slots(%State{} = state) do
    State.live_active_running_count(state.running) + pending_rework_claims(state)
  end

  # Correlated resumes can be accepted before the worker confirms :working.
  # Reserve admission capacity without counting the still-paused worker as active.
  defp pending_resume_slots(state, running) do
    Enum.count(running, fn {id, entry} ->
      pending_resume?(state, id, entry) and
        State.reserved_paused_running_count(%{id => entry}) == 0
    end)
  end

  @spec pending_resume_count(State.t(), term(), (map() -> boolean())) :: non_neg_integer()
  def pending_resume_count(state, except_id, predicate) do
    Enum.count(state.running, fn {id, entry} -> id != except_id and pending_resume?(state, id, entry) and predicate.(entry) end)
  end

  defp pending_resume?(state, id, entry) do
    State.paused_running_entry?(entry) and
      match?(%{action: :resume}, ControlLifecycle.current_pending(state.control_lifecycle, id))
  end

  defp pending_rework_claims(%State{tracker_tasks: tasks}) when is_map(tasks),
    do: Enum.count(tasks, &match?({_ref, %{key: {:rework_claim, _id}}}, &1))

  defp pending_rework_claims(_state), do: 0

  # A worker that replaces the issue's own entry (backend or account swap)
  # inherits whatever slot that entry holds and needs a free one otherwise.
  @spec replacement_slot_available?(State.t(), term()) :: boolean()
  def replacement_slot_available?(%State{} = s, _issue_id) when effective_paused?(s), do: false

  def replacement_slot_available?(%State{} = state, issue_id),
    do: effective_concurrent_agent_limit(state) > used_slots(state, Map.delete(state.running, issue_id))

  # A paused entry resumes only if the fleet has room without it: active
  # workers plus every *other* paused entry still reserving a slot (#4694).
  @spec resume_fleet_slot_available?(State.t(), map()) :: boolean()
  def resume_fleet_slot_available?(%State{} = state, running_entry) do
    if holds_paused_reservation?(running_entry) do
      active_slots(state) < effective_concurrent_agent_limit(state)
    else
      others = Map.delete(state.running, get_in(running_entry, [:issue, Access.key(:id)]))
      used_slots(state, others) < effective_concurrent_agent_limit(state)
    end
  end

  defp holds_paused_reservation?(%{issue: %{id: issue_id}} = running_entry) do
    State.reserved_paused_running_count(%{issue_id => running_entry}) > 0
  end

  defp holds_paused_reservation?(_running_entry), do: false

  @spec available_slots(State.t()) :: non_neg_integer()
  def available_slots(%State{} = s) when effective_paused?(s), do: 0

  def available_slots(%State{} = state) do
    max(min(effective_concurrent_agent_limit(state) - used_slots(state), MachineGrant.headroom()), 0)
  end

  # Resumes awaiting their worker's acknowledgement become active agents, so a
  # manual start counts them too.
  @spec manual_active_slot_available?(State.t()) :: boolean()
  def manual_active_slot_available?(state) do
    limit = if ResourceEnvelope.enabled?(state), do: effective_concurrent_agent_limit(state), else: max_concurrent_agent_limit(state)
    active_slots(state) + pending_resume_count(state, nil, fn _entry -> true end) < limit
  end

  @spec resume_worker_slot_available?(State.t(), term(), term()) :: boolean()
  def resume_worker_slot_available?(state, worker_host, except_id \\ nil)

  def resume_worker_slot_available?(%State{} = state, worker_host, except_id) when is_binary(worker_host),
    do: worker_host_slots_available?(state, worker_host, except_id)

  def resume_worker_slot_available?(%State{}, _worker_host, _except_id), do: true

  @spec dispatch_slots_available?(Issue.t(), State.t()) :: boolean()
  def dispatch_slots_available?(%Issue{} = issue, %State{} = state), do: dispatch_slots_decline(issue, state) == nil

  # Names the counter that refused a slot, so a decline never reads
  # `fleet_capacity` when the machine grant refused (#8276).
  @spec dispatch_slots_decline(Issue.t(), State.t()) :: nil | :machine_capacity | :fleet_capacity | :reserved_slot
  def dispatch_slots_decline(%Issue{} = issue, %State{} = state) do
    case Map.get(state.priority_dispatch_reservations, issue.id) do
      # The reserved rebase slot sits outside the fleet limit (#8801).
      :rebase -> rebase_slot_decline(state)
      reservation_limit -> limited_slots_decline(issue, state, reservation_limit)
    end
  end

  defp rebase_slot_decline(%State{} = s) when effective_paused?(s), do: :fleet_capacity
  defp rebase_slot_decline(_state), do: if(MachineGrant.headroom() <= 0, do: :machine_capacity)

  defp limited_slots_decline(issue, state, reservation_limit) do
    reserved? = is_integer(reservation_limit) and not ResourceEnvelope.enabled?(state)
    local_free = if reserved?, do: min(reservation_limit, max_concurrent_agent_limit(state)) - used_slots(state), else: local_available_slots(state)
    waiters = if reserved?, do: 0, else: slot_waiters(state, issue.id) + retry_holds(state, issue)

    cond do
      local_free <= waiters -> :fleet_capacity
      MachineGrant.headroom() <= waiters -> :machine_capacity
      not reserved? and local_free - waiters <= ReservedSlots.held_for_others(issue, state) -> :reserved_slot
      true -> nil
    end
  end

  defp local_available_slots(%State{} = s) when effective_paused?(s), do: 0
  defp local_available_slots(%State{} = state), do: effective_concurrent_agent_limit(state) - used_slots(state)

  # A higher-priority ticket whose agent just failed is retried after a short backoff.
  # Its freed slot went to the next fresh candidate in that gap, and the retry then
  # waited for capacity behind lower-priority work (open-games #4 behind #996,
  # 2026-11-24). Only failure-backoff and continuation retries due within this window
  # keep a slot from lower-priority candidates. Waits that re-arm every dispatch
  # interval (dependency, model limit, budget hold, GitHub outage) hold nothing, or a
  # blocked high-priority ticket would withhold a slot most of the time.
  @retry_hold_window_ms 60_000
  @slot_holding_retries [nil, :continuation]

  defp retry_holds(state, %Issue{id: issue_id, priority: priority}) do
    rank = DispatchPolicy.priority_rank(priority)
    due_by = System.monotonic_time(:millisecond) + @retry_hold_window_ms

    Enum.count(state.retry_attempts, fn {id, retry} ->
      id != issue_id and not Map.has_key?(state.running, id) and Map.get(retry, :delay_type) in @slot_holding_retries and
        DispatchPolicy.priority_rank(Map.get(retry, :priority)) < rank and
        is_integer(Map.get(retry, :due_at_ms)) and retry.due_at_ms <= due_by
    end)
  end

  # Ready resumes get the next free slots ahead of normal dispatch (#5788).
  defp slot_waiters(state, issue_id) do
    Enum.count(state.running, fn {id, entry} ->
      id != issue_id and (usage_limit_waiter?(entry) or QueuedResumes.ready?(state, entry))
    end)
  end

  defp usage_limit_waiter?(entry) do
    Map.get(entry, :awaiting_fleet_slot) == true and State.paused_running_entry?(entry) and
      Map.get(entry, :paused_reason) == :usage_limit_exhausted
  end

  # Names the counter that refused a resume, for the operator-facing reason.
  @spec fleet_capacity_detail(State.t(), map()) :: map()
  def fleet_capacity_detail(%State{} = state, running_entry) do
    others = Map.delete(state.running, get_in(running_entry, [:issue, Access.key(:id)]))

    %{
      used: used_slots(state, others),
      active: State.active_running_count(others) + pending_rework_claims(state),
      paused_holds: State.reserved_paused_running_count(others),
      limit: effective_concurrent_agent_limit(state),
      max: max_concurrent_agent_limit(state)
    }
  end
end
