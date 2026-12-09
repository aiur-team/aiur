defmodule Aiur.Orchestrator.PressureAdmission do
  @moduledoc false

  alias Aiur.{Config, SystemCgroup, SystemPressure}
  alias Aiur.Orchestrator.{DispatchPolicy, EnvelopeResume, Slots, State, SustainedLoad}

  @priority_bypass_pressure_ceiling 90.0

  @spec sample() :: map()
  def sample do
    quota = SystemCgroup.cpu_quota()
    cgroup_pressure = if is_number(quota), do: SystemCgroup.cpu_pressure(), else: :unavailable
    pressure = if is_number(quota), do: cgroup_pressure, else: SystemPressure.cpu()
    fallback? = pressure == :unavailable

    %{
      cpu_pressure: pressure,
      cpu_pressure_source: if(is_number(quota), do: :cgroup, else: :host),
      cpu_quota: quota,
      pressure_threshold: Config.max_cpu_pressure(),
      pressure_target: Config.target_cpu_pressure(),
      load: quota_load(quota),
      schedulers: max(1, quota_schedulers(quota)),
      target: if(fallback?, do: Config.target_load_average(), else: nil),
      load_threshold: if(fallback?, do: Config.max_load_average(), else: nil),
      run_queue_threshold: if(fallback?, do: Config.run_queue_threshold(), else: nil),
      cpu_snapshot: if(is_number(quota), do: :unavailable, else: DispatchPolicy.read_cpu(Config.target_load_average(), Config.run_queue_threshold(), Config.max_load_average()))
    }
  end

  defp quota_schedulers(quota) when is_number(quota), do: floor(quota)
  defp quota_schedulers(_quota), do: System.schedulers_online()

  defp quota_load(quota) when is_number(quota), do: :unavailable
  defp quota_load(_quota), do: DispatchPolicy.read_load(Config.max_load_average(), Config.target_load_average())

  @spec cpu_gate(map()) :: :dispatch | {:hold, map()}
  def cpu_gate(%{cpu_pressure: %{avg60: value}, pressure_threshold: threshold}) do
    if is_number(threshold) and value > threshold,
      do: {:hold, %{signal: :cpu_pressure, measured: value, threshold: threshold}},
      else: :dispatch
  end

  def cpu_gate(%{cpu_pressure: :unavailable} = probes) do
    cond do
      is_number(Map.get(probes, :cpu_quota)) -> :dispatch
      Map.get(probes, :cpu_headroom, :unavailable) == :unavailable -> raw_load_gate(probes)
      true -> fallback_cpu_gate(probes)
    end
  end

  def cpu_gate(probes), do: fallback_cpu_gate(probes)

  @doc false
  @spec priority_bypass_allowed?(map()) :: boolean()
  def priority_bypass_allowed?(sample) when is_map(sample) do
    pressure = get_in(sample, [:cpu_pressure, :avg60])
    load = Map.get(sample, :load, :unavailable)
    threshold = Map.get(sample, :load_threshold) || Config.max_load_average()
    schedulers = Map.get(sample, :schedulers)

    cond do
      is_number(pressure) ->
        pressure <= @priority_bypass_pressure_ceiling

      is_number(load) and is_number(threshold) and threshold > 0 and is_integer(schedulers) and schedulers > 0 ->
        load <= threshold * schedulers

      true ->
        false
    end
  end

  def priority_bypass_allowed?(_sample), do: false

  defp raw_load_gate(probes) do
    case DispatchPolicy.load_gate(probes.load, probes.load_threshold, probes.schedulers) do
      :hold -> {:hold, %{signal: :load, measured: probes.load, threshold: probes.load_threshold * probes.schedulers}}
      :dispatch -> :dispatch
    end
  end

  defp fallback_cpu_gate(probes) do
    headroom = Map.get(probes, :cpu_headroom, :unavailable)
    run_queue = DispatchPolicy.run_queue_admission_reason(probes.runnable, probes.schedulers, probes.run_queue_threshold, headroom)

    if run_queue == :dispatch,
      do: DispatchPolicy.load_admission_reason(probes.load, probes.load_threshold, probes.schedulers, headroom),
      else: run_queue
  end

  @spec constraints(map()) :: [:dispatch | {:hold, map()}]
  def constraints(probes) do
    headroom = Map.get(probes, :cpu_headroom, :unavailable)

    if is_map(probes[:cpu_pressure]) or (Map.has_key?(probes, :cpu_pressure) and headroom == :unavailable) do
      [cpu_gate(probes)]
    else
      [
        DispatchPolicy.load_admission_reason(probes.load, probes.load_threshold, probes.schedulers, headroom),
        DispatchPolicy.run_queue_admission_reason(probes.runnable, probes.schedulers, probes.run_queue_threshold, headroom)
      ]
    end
  end

  @spec update(State.t(), map(), integer(), boolean(), boolean()) :: State.t()
  def update(state, %{cpu_pressure: %{avg60: pressure}} = probes, now_ms, demand?, fresh?) do
    target = probes.pressure_target
    soft_pressure = discount_niced_background(pressure, Map.get(probes, :cpu_headroom, :unavailable))
    state = reset_signal(state, :cpu_pressure)
    previous = EnvelopeResume.validate(state.load_envelope_state, target, probes.schedulers)
    count = if fresh?, do: SustainedLoad.count(soft_pressure, target, 1, previous), else: Map.get(previous, :overload_samples, 0)
    effective = state.effective_concurrent_agents || Slots.max_concurrent_agent_limit(state)
    limit = Slots.max_concurrent_agent_limit(state)
    bootstrap? = Map.get(previous, :bootstrap_complete?, false)
    used_slots = Slots.used_slots(state)

    {next, decreased_at} =
      if bootstrap_hold?(effective, previous, target, fresh?),
        do: {1, nil},
        else:
          adjust(effective, previous, soft_pressure, target, count, now_ms, fresh?, %{
            limit: limit,
            used_slots: used_slots,
            demand?: demand?
          })

    envelope =
      next_envelope(previous, %{
        next: next,
        effective: effective,
        limit: limit,
        used_slots: used_slots,
        count: count,
        pressure: soft_pressure,
        target: target,
        fresh?: fresh?,
        now_ms: now_ms,
        decreased_at: decreased_at,
        bootstrap?: bootstrap?,
        snapshot: if(is_map(probes.cpu_snapshot), do: probes.cpu_snapshot)
      })

    %{
      state
      | effective_concurrent_agents: next,
        load_envelope_state: envelope
    }
  end

  def update(state, probes, now_ms, demand?, fresh?) do
    state = reset_signal(state, :load)
    next = DispatchPolicy.update_load_envelope(state, if(fresh?, do: probes.load, else: :unavailable), probes.target, probes.schedulers, now_ms, probes.cpu_snapshot, demand?)
    put_in(next.load_envelope_state[:signal], :load)
  end

  # The envelope map carries the change stamp, the reason the last change
  # happened, and the reason the current level is holding or ramping. Splitting
  # it out of update/5 keeps the admission branch readable and gives
  # `aiur status` one place to read its explanation from (#7470).
  defp next_envelope(previous, %{next: next, effective: effective, limit: limit} = change) do
    previous =
      if change.fresh?,
        do: EnvelopeResume.observe(previous, change.used_slots, next, effective, change.pressure, change.target, change.count),
        else: previous

    changed? = next != effective
    reason = envelope_reason(next, effective, change.pressure, change.target, change.count, change.fresh?, limit)

    Map.merge(previous, %{
      last_decrease_ms: change.decreased_at,
      overload_samples: change.count,
      bootstrap_complete?: change.bootstrap? or change.fresh?,
      signal: :cpu_pressure,
      cpu_snapshot: change.snapshot,
      last_change_at_ms: if(changed?, do: change.now_ms, else: Map.get(previous, :last_change_at_ms)),
      last_change_reason: if(changed?, do: reason, else: Map.get(previous, :last_change_reason)),
      hold_since_ms: if(next < effective, do: nil, else: Map.get(previous, :hold_since_ms) || change.now_ms),
      hold_reason: reason
    })
  end

  # Niced CPU outside the daemon and registered fleet-agent trees (including
  # Executor review work) is treated as reclaimable by the fleet. cpu_gate/1
  # still enforces raw host PSI as the hard admission ceiling.
  defp discount_niced_background(pressure, %{background_percent: background}) when is_number(background),
    do: max(0.0, pressure - background)

  defp discount_niced_background(pressure, _headroom), do: pressure

  defp reset_signal(state, signal) do
    if Map.get(state.load_envelope_state, :signal, signal) == signal,
      do: state,
      else: put_in(state.load_envelope_state[:overload_samples], 0)
  end

  defp bootstrap_hold?(effective, previous, target, fresh?),
    do:
      fresh? and is_number(target) and effective == 1 and is_nil(previous.last_decrease_ms) and
        not is_integer(previous[:resume_level]) and not Map.get(previous, :bootstrap_complete?, false)

  defp adjust(_effective, _previous, _pressure, nil, _count, _now, _fresh?, %{limit: limit}), do: {limit, nil}
  # A stale sample is no evidence of overload, so it holds only as long as a
  # band hold does: it expires after the cooldown while work waits (#8676).
  defp adjust(effective, previous, _pressure, _target, _count, now, false, %{limit: limit} = opts),
    do: bounded_hold(effective, previous, now, limit, Map.get(opts, :demand?, false))

  defp adjust(effective, previous, pressure, target, count, now, true, %{limit: limit, used_slots: used_slots} = opts) do
    last = previous.last_decrease_ms

    cond do
      pressure > target ->
        SustainedLoad.decrease(min(effective, limit), last, %{
          overload_samples: count,
          now_ms: now,
          cooldown_ms: Config.load_cooldown_seconds() * 1_000,
          running_floor: max(div(used_slots + 1, 2), Map.get(previous, :safe_level, 1))
        })

      pressure < target * 0.8 ->
        ramp(effective, previous, pressure, target, limit)

      true ->
        bounded_hold(effective, previous, now, limit, Map.get(opts, :demand?, false))
    end
  end

  # Between 80% of the target and the target the envelope neither ramps nor
  # reduces: that band is the hysteresis keeping growth from overshooting
  # straight into a halving. Holding in it without a bound was the #7470 stall
  # — a host that recovered to just under the target left the envelope at its
  # reduced value while tickets waited for slots, because only samples below
  # 80% of target ramp. With dispatchable work waiting, a hold therefore
  # expires after the reduction cooldown and probes upward by one step per
  # poll until the configured cap; a genuinely overloaded host still reduces
  # first.
  defp bounded_hold(effective, previous, now, limit, demand?) do
    current = min(effective, limit)
    next = min(current + Config.load_ramp_step(), limit)
    held_ms = if is_integer(previous[:hold_since_ms]), do: now - previous.hold_since_ms, else: 0

    if demand? and next > current and held_ms >= Config.load_cooldown_seconds() * 1_000,
      do: {next, if(next == limit, do: nil, else: previous.last_decrease_ms)},
      else: {current, previous.last_decrease_ms}
  end

  defp ramp(effective, previous, pressure, target, limit) do
    resume = EnvelopeResume.level(previous, target)
    # A saved safe level only accelerates the initial resume to that level.
    # It must not disable probing for the lifetime of this daemon after a
    # sustained decrease; each recovered fresh sample continues ramping.
    fast? = is_integer(resume) and (effective < resume or pressure < target / 2)
    ceiling = if is_integer(resume) and effective < resume, do: min(max(resume, effective + Config.load_ramp_step()), limit), else: limit
    next = if fast?, do: min(max(effective + Config.load_ramp_step(), min(effective * 2, effective + 3)), ceiling), else: min(effective + Config.load_ramp_step(), limit)
    {next, if(next == limit, do: nil, else: previous.last_decrease_ms)}
  end

  defp envelope_reason(next, previous, _pressure, _target, _count, _fresh?, _limit) when next < previous, do: "CPU pressure above target; envelope reduced to #{next}"

  defp envelope_reason(next, previous, _pressure, _target, _count, false, _limit) when next > previous,
    do: "waiting for a fresh CPU pressure sample; hold expired, envelope increased to #{next}"

  defp envelope_reason(_next, _previous, _pressure, _target, _count, false, _limit), do: "waiting for a fresh CPU pressure sample"

  defp envelope_reason(next, previous, pressure, target, _count, _fresh?, _limit)
       when next > previous and is_number(target) and is_number(pressure) and pressure >= target * 0.8,
       do: "CPU pressure #{pressure}% is in the target band; hold expired, envelope increased to #{next}"

  defp envelope_reason(next, previous, _pressure, _target, _count, _fresh?, _limit) when next > previous, do: "CPU pressure below ramp threshold; envelope increased to #{next}"

  defp envelope_reason(_next, _previous, pressure, target, _count, _fresh?, _limit) when is_number(target) and pressure >= target,
    do: "holding: CPU pressure #{pressure}% is at or above target #{target}%"

  defp envelope_reason(next, _previous, _pressure, _target, _count, _fresh?, limit) when next >= limit, do: "holding: envelope is at the configured cap #{next}"

  defp envelope_reason(_next, _previous, pressure, target, _count, _fresh?, _limit) when is_number(target),
    do: "holding: CPU pressure #{pressure}% is in the target band (above #{target * 0.8}%, below #{target}%); probing upward after #{Config.load_cooldown_seconds()}s while work waits"

  defp envelope_reason(_next, _previous, _pressure, _target, _count, _fresh?, _limit), do: "holding: AIMD target unavailable"

  @spec envelope_signal(map()) :: {number() | :unavailable, number() | nil, pos_integer()}
  def envelope_signal(%{cpu_pressure: %{avg60: value}, pressure_target: target}), do: {value, target, 1}

  def envelope_signal(probes),
    do: {Aiur.SystemLoad.gate_signal(probes.load, Map.get(probes, :cpu_headroom, :unavailable), probes.schedulers), probes.target, probes.schedulers}

  @spec envelope_context(map()) :: map()
  def envelope_context(sample) do
    {value, target, schedulers} = envelope_signal(sample)
    pressure? = is_map(sample[:cpu_pressure])

    %{
      load: value,
      target: target,
      schedulers: schedulers,
      metric: if(pressure?, do: "CPU PSI some avg60 (%)", else: "load"),
      ramp_threshold: if(pressure? and is_number(target), do: target * 0.8, else: target),
      threshold: if(is_number(target) and is_integer(schedulers), do: target * schedulers, else: :unavailable)
    }
  end

  @spec status_sample(map()) :: map()
  def status_sample(probes) do
    Map.take(probes, [:cpu_pressure, :cpu_pressure_source, :pressure_threshold, :pressure_target, :memory_mb, :memory_threshold_mb, :cgroup_memory_threshold])
  end
end
