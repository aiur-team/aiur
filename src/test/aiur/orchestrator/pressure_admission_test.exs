defmodule Aiur.Orchestrator.PressureAdmissionTest do
  use Aiur.TestSupport
  alias Aiur.Events.{Exchange, Publisher}
  alias Aiur.{Issue, Orchestrator, SystemPressure, Workflow}
  alias Aiur.Orchestrator.{Dispatcher, DispatchPolicy, IssueSync, PressureAdmission, Slots, State}
  alias Aiur.Orchestrator.Dispatcher.Capacity

  setup do
    write_workflow_file!(Workflow.workflow_file_path(),
      max_concurrent_agents: 20,
      max_cpu_pressure: 20.0,
      target_cpu_pressure: 10.0,
      load_ramp_step: 1,
      load_cooldown_seconds: 60,
      min_free_memory_mb: 4096,
      cgroup_memory_threshold: 0.8
    )

    :ok
  end

  test "high D-state load and four busy builds do not hold a low-pressure fleet" do
    state = %State{max_concurrent_agents: 20, effective_concurrent_agents: 20}
    probes = probes(2.65)
    sampled = dispatch(state, probes, 60_000)
    assert sampled.capacity_hold == nil
    assert sampled.effective_concurrent_agents == 20
    assert Enum.any?(sampled.running, fn {id, _} -> id == "selected" end)
    refute Enum.any?(sampled.dispatch_capacity_constraints, &(&1.kind in [:load, :run_queue, :build_queue]))
  end

  # Acceptance criterion 1: a pressure episode drives the envelope down, then
  # fresh recovered samples must grow it by at least load_ramp_step per poll
  # until the configured cap. The saved safe level floors the decrease at 6,
  # so the recovered envelope starts at its resume level and has to keep
  # growing past it — the case #7470 stalled in.
  test "fresh low PSI samples grow the envelope on every poll after a pressure episode" do
    state = %State{
      max_concurrent_agents: 12,
      effective_concurrent_agents: 12,
      load_envelope_state: %{
        last_decrease_ms: 120_000,
        bootstrap_complete?: true,
        signal: :cpu_pressure,
        safe_level: 6,
        resume_level: 6,
        record_schedulers: 16,
        recorded_at: DateTime.utc_now()
      }
    }

    pressured = Enum.reduce(1..3, state, fn poll, current -> update(current, 25.0, poll * 120_000) end)
    assert pressured.effective_concurrent_agents == 6
    assert pressured.load_envelope_state.sustained_decrease?
    assert pressured.load_envelope_state.resume_level == 6

    recovered =
      [7.0, 4.0, 4.0, 4.0]
      |> Enum.with_index(1)
      |> Enum.scan(pressured, fn {pressure, poll}, current -> update(current, pressure, 480_000 + poll * 120_000) end)

    envelopes = Enum.map(recovered, & &1.effective_concurrent_agents)
    assert envelopes == [7, 10, 12, 12]

    growths =
      [6 | envelopes]
      |> Enum.chunk_every(2, 1, :discard)
      |> Enum.map(fn [before, next] -> next - before end)

    assert Enum.all?(Enum.take(growths, 3), &(&1 >= Config.load_ramp_step()))
    assert List.last(growths) == 0
  end

  test "deeply recovered PSI probes faster than one step per poll after a sustained decrease" do
    state = %State{
      max_concurrent_agents: 12,
      effective_concurrent_agents: 6,
      load_envelope_state: %{
        last_decrease_ms: 240_000,
        sustained_decrease?: true,
        bootstrap_complete?: true,
        signal: :cpu_pressure,
        safe_level: 6,
        resume_level: 6,
        record_schedulers: 16,
        recorded_at: DateTime.utc_now()
      }
    }

    recovered = Enum.scan(1..2, state, fn poll, current -> update(current, 4.0, 240_000 + poll * 120_000) end)
    assert Enum.map(recovered, & &1.effective_concurrent_agents) == [9, 12]
  end

  test "PSI envelope grows back while a recovered sample stays in the target band" do
    state = %State{
      max_concurrent_agents: 12,
      effective_concurrent_agents: 12,
      load_envelope_state: %{last_decrease_ms: nil, bootstrap_complete?: true, signal: :cpu_pressure}
    }

    pressured = Enum.reduce(1..3, state, fn poll, current -> update(current, 25.0, poll * 120_000) end)
    assert pressured.effective_concurrent_agents == 6

    [held | recovered] = Enum.scan(1..8, pressured, fn poll, current -> update(current, 9.0, (poll + 3) * 120_000) end)

    assert held.effective_concurrent_agents == 6

    assert held.load_envelope_state.hold_reason ==
             "holding: CPU pressure 9.0% is in the target band (above 8.0%, below 10.0%); probing upward after 60s while work waits"

    assert Enum.map(recovered, & &1.effective_concurrent_agents) == [7, 8, 9, 10, 11, 12, 12]

    assert List.last(recovered).load_envelope_state.hold_reason == "holding: envelope is at the configured cap 12"
  end

  test "AIMD status reports the last change and current pressure hold reason" do
    initial = %State{max_concurrent_agents: 12, effective_concurrent_agents: 12}
    decreased = Enum.reduce(1..3, initial, fn poll, current -> update(current, 11.0, poll * 120_000) end)
    status = Slots.max_concurrent_agent_status(decreased)

    assert status.effective == 6
    assert status.envelope_last_change_at_ms == 360_000
    assert status.envelope_last_change_reason == "CPU pressure above target; envelope reduced to 6"
    assert status.envelope_hold_reason == "CPU pressure above target; envelope reduced to 6"

    recovered = update(decreased, 7.0, 480_000)
    recovered_status = Slots.max_concurrent_agent_status(recovered)
    assert recovered_status.envelope_last_change_at_ms == 480_000
    assert recovered_status.envelope_last_change_reason == "CPU pressure below ramp threshold; envelope increased to 7"
    assert recovered_status.envelope_hold_reason == "CPU pressure below ramp threshold; envelope increased to 7"
  end

  test "normal dispatch selection admits the configured 20 model-waiting agents" do
    issues = for id <- 1..25, do: %Issue{id: "#{id}", identifier: "repo##{id}", title: "waiting", state: "todo"}

    select = fn state, tickets ->
      Enum.reduce(tickets, state, fn ticket, current ->
        if DispatchPolicy.should_dispatch_issue?(ticket, current),
          do: %{current | running: Map.put(current.running, ticket.id, %{issue: ticket, control: %{status: :working}, worker_host: nil})},
          else: current
      end)
    end

    now = 60_000

    sampled =
      Dispatcher.maybe_choose_under_load(%State{max_concurrent_agents: 20, effective_concurrent_agents: 20}, issues, select,
        now_ms: now,
        admission_probes_fun: fn -> Map.merge(probes(2.65), %{sampled_at_ms: now, sample_id: now}) end
      )

    assert map_size(sampled.running) == 20
    assert Slots.available_slots(sampled) == 0
  end

  test "CPU pressure holds immediately with exact percent threshold and memory takes precedence" do
    probes = probes(20.01)
    assert {:hold, %{signal: :cpu_pressure, measured: 20.01, threshold: 20.0}} = DispatchPolicy.admission_gate(probes)
    assert :dispatch = DispatchPolicy.admission_gate(probes(20.0))
    assert {:hold, %{signal: :memory, measured: 4095, threshold: 4096}} = DispatchPolicy.admission_gate(%{probes | memory_mb: 4095})
    sampled = dispatch(%State{max_concurrent_agents: 20, effective_concurrent_agents: 20}, probes, 60_000)
    assert sampled.running == %{}
    assert %{signal: :cpu_pressure, measured: 20.01, threshold: 20.0} = sampled.capacity_hold
    assert Enum.any?(sampled.dispatch_capacity_constraints, &(&1.kind == :cpu_pressure))
    assert Slots.max_concurrent_agent_status(sampled).cpu_pressure == %{avg10: 20.01, avg60: 20.01}
  end

  test "real probe wiring and auto-resume use PSI, then explicitly fall back when PSI disappears" do
    Application.put_env(:aiur, :loadavg_source_override, fn -> {:ok, "99.0 99.0 99.0 1/1 1"} end)
    Application.put_env(:aiur, :cpu_pressure_source_override, fn -> {:ok, "some avg10=95 avg60=2.65 avg300=1 total=1"} end)
    Application.put_env(:aiur, :meminfo_source_override, fn -> {:ok, "MemAvailable: 8388608 kB\n"} end)
    Application.put_env(:aiur, :build_gate_status_override, fn -> %{enabled?: true, capacity: 4, active: 4, queued: 2} end)
    sample = PressureAdmission.sample()
    assert sample.cpu_pressure == SystemPressure.cpu()
    assert sample.target == nil
    assert sample.load_threshold == nil
    assert sample.run_queue_threshold == nil
    state = %State{max_concurrent_agents: 20, effective_concurrent_agents: 20}
    assert Dispatcher.auto_resume_admission(state) == :dispatch
    Application.put_env(:aiur, :cpu_pressure_source_override, fn -> {:ok, "some avg10=95 avg60=21 avg300=1 total=1"} end)
    assert Dispatcher.auto_resume_admission(state) == {:hold, :cpu_pressure}
    Application.put_env(:aiur, :cpu_pressure_source_override, fn -> {:error, :enoent} end)
    assert PressureAdmission.sample().load_threshold == 1.5
    assert Dispatcher.auto_resume_admission(state) == {:hold, :load}
  end

  test "a quota-backed cgroup CPU pressure probe wins over low host loadavg" do
    root = Path.join(System.tmp_dir!(), "aiur-cgroup-pressure-#{System.unique_integer([:positive])}")
    File.mkdir_p!(root)
    File.write!(Path.join(root, "cpu.max"), "200000 100000")
    File.write!(Path.join(root, "cpu.pressure"), "some avg10=60 avg60=30 avg300=10 total=2\n")
    previous_root = Application.get_env(:aiur, :cgroup_root_override)
    previous_pressure = Application.get_env(:aiur, :cpu_pressure_source_override)
    previous_load = Application.get_env(:aiur, :loadavg_source_override)

    on_exit(fn ->
      restore_app_env(:cgroup_root_override, previous_root)
      restore_app_env(:cpu_pressure_source_override, previous_pressure)
      restore_app_env(:loadavg_source_override, previous_load)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    Application.put_env(:aiur, :cgroup_root_override, root)
    Application.put_env(:aiur, :cpu_pressure_source_override, fn -> {:ok, "some avg10=0 avg60=0 avg300=0 total=0"} end)
    Application.put_env(:aiur, :loadavg_source_override, fn -> {:ok, "0.01 0.01 0.01 1/1 1"} end)

    sample = PressureAdmission.sample()
    result = PressureAdmission.cpu_gate(Map.merge(sample, %{schedulers: 2, load_threshold: 1.5}))
    assert result == {:hold, %{signal: :cpu_pressure, measured: 30.0, threshold: 20.0}}
  end

  test "quota containers do not fall back to host load when cgroup PSI is absent" do
    root = Path.join(System.tmp_dir!(), "aiur-cgroup-no-psi-#{System.unique_integer([:positive])}")
    File.mkdir_p!(root)
    File.write!(Path.join(root, "cpu.max"), "200000 100000")
    previous_root = Application.get_env(:aiur, :cgroup_root_override)
    previous_load = Application.get_env(:aiur, :loadavg_source_override)

    on_exit(fn ->
      restore_app_env(:cgroup_root_override, previous_root)
      restore_app_env(:loadavg_source_override, previous_load)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    Application.put_env(:aiur, :cgroup_root_override, root)
    Application.put_env(:aiur, :loadavg_source_override, fn -> {:ok, "99.0 99.0 99.0 1/1 1"} end)

    sample = PressureAdmission.sample()
    assert sample.cpu_pressure == :unavailable
    assert sample.load == :unavailable
    assert :dispatch = PressureAdmission.cpu_gate(Map.merge(sample, %{schedulers: 2, load_threshold: 1.5}))
  end

  test "cgroup memory above the configured share holds new dispatch" do
    root = Path.join(System.tmp_dir!(), "aiur-cgroup-memory-#{System.unique_integer([:positive])}")
    File.mkdir_p!(root)
    File.write!(Path.join(root, "memory.current"), "891289600")
    File.write!(Path.join(root, "memory.max"), "1073741824")
    File.write!(Path.join(root, "memory.stat"), "inactive_file 0\n")
    previous_root = Application.get_env(:aiur, :cgroup_root_override)
    previous_meminfo = Application.get_env(:aiur, :meminfo_source_override)

    on_exit(fn ->
      restore_app_env(:cgroup_root_override, previous_root)
      restore_app_env(:meminfo_source_override, previous_meminfo)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    Application.put_env(:aiur, :cgroup_root_override, root)
    Application.put_env(:aiur, :meminfo_source_override, fn -> flunk("cgroup memory must be preferred") end)

    probes = Capacity.admission_probes()
    assert probes.memory_mb == 174
    assert probes.memory_threshold_mb == 204
    assert {:hold, %{signal: :memory}} = DispatchPolicy.admission_gate(Map.put(probes, :queued_demand?, true))
  end

  test "cgroup memory admission discounts inactive file pages" do
    root = Path.join(System.tmp_dir!(), "aiur-cgroup-inactive-file-#{System.unique_integer([:positive])}")
    File.mkdir_p!(root)
    File.write!(Path.join(root, "memory.current"), "943718400")
    File.write!(Path.join(root, "memory.max"), "1073741824")
    File.write!(Path.join(root, "memory.stat"), "inactive_file 104857600\n")
    previous_root = Application.get_env(:aiur, :cgroup_root_override)

    on_exit(fn ->
      restore_app_env(:cgroup_root_override, previous_root)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    Application.put_env(:aiur, :cgroup_root_override, root)
    probes = Capacity.admission_probes()

    # 900 MiB current minus 100 MiB inactive file leaves 800 MiB active,
    # below the 80% (819.2 MiB) admission limit.
    assert probes.memory_mb == 224
    assert :dispatch = DispatchPolicy.admission_gate(Map.put(probes, :queued_demand?, true))
  end

  test "explicit concurrent-agent configuration overrides cgroup memory sizing" do
    root = Path.join(System.tmp_dir!(), "aiur-cgroup-default-cap-#{System.unique_integer([:positive])}")
    File.mkdir_p!(root)
    estimated_agent_bytes = Aiur.Config.default_agent_memory_estimate_mb() * 1_048_576
    File.write!(Path.join(root, "cpu.max"), "800000 100000")
    File.write!(Path.join(root, "memory.max"), Integer.to_string(estimated_agent_bytes * 3))
    previous_root = Application.get_env(:aiur, :cgroup_root_override)

    on_exit(fn ->
      restore_app_env(:cgroup_root_override, previous_root)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    Application.put_env(:aiur, :cgroup_root_override, root)
    write_workflow_file!(Workflow.workflow_file_path(), max_concurrent_agents: nil)
    assert Aiur.Config.max_concurrent_agents() == 3

    write_workflow_file!(Workflow.workflow_file_path(), max_concurrent_agents: 20)
    assert Aiur.Config.max_concurrent_agents() == 20
  end

  test "AIMD ramps to 20 under low PSI despite high load and occupied builds" do
    state = %State{max_concurrent_agents: 20, effective_concurrent_agents: 1}
    states = Enum.scan(1..20, state, fn id, current -> update(current, 2.65, id * 60_000) end)
    assert Enum.map(states, & &1.effective_concurrent_agents) == [1] ++ Enum.to_list(2..20)
  end

  test "AIMD rejects short bursts, decreases sustained pressure with cooldown, and uses a recovery band" do
    state = %State{max_concurrent_agents: 20, effective_concurrent_agents: 20}
    states = Enum.scan(Enum.with_index([11.0, 11.0, 8.0, 11.0, 11.0, 11.0, 11.0, 11.0]), state, fn {pressure, index}, current -> update(current, pressure, (index + 1) * 30_000) end)
    assert Enum.map(states, & &1.effective_concurrent_agents) == [20, 20, 20, 20, 20, 10, 10, 5]
    decreased = List.last(states)
    for pressure <- [8.0, 9.99, 10.0], do: assert(update(decreased, pressure, 300_000).effective_concurrent_agents == 5)
    assert update(decreased, 7.99, 300_000).effective_concurrent_agents == 6
    assert PressureAdmission.update(decreased, probes(2.0), 300_000, true, false).effective_concurrent_agents == 5
    disabled = PressureAdmission.update(decreased, %{probes(99.0) | pressure_target: nil}, 300_000, true, true)
    assert disabled.effective_concurrent_agents == 20
  end

  test "niced background CPU is discounted from the soft PSI target but not the hard ceiling" do
    state = %State{max_concurrent_agents: 20, effective_concurrent_agents: 10}
    sample = %{probes(11.0) | cpu_headroom: %{background_percent: 4.0}}

    adjusted = PressureAdmission.update(state, sample, 60_000, true, true)
    assert adjusted.effective_concurrent_agents == 11
    assert adjusted.load_envelope_state.overload_samples == 0

    held = dispatch(%State{max_concurrent_agents: 20, effective_concurrent_agents: 10}, %{sample | cpu_pressure: %{avg10: 25.0, avg60: 25.0}}, 120_000)
    assert %{signal: :cpu_pressure, measured: 25.0, threshold: 20.0} = held.capacity_hold
    assert held.running == %{}
  end

  test "switching between PSI and fallback never combines overload streaks" do
    state = %State{max_concurrent_agents: 20, effective_concurrent_agents: 20}
    two = state |> update(11.0, 60_000) |> update(11.0, 120_000)
    fallback = %{probes(11.0) | cpu_pressure: :unavailable, target: 1.0}
    switched = PressureAdmission.update(two, fallback, 180_000, true, true)
    assert switched.effective_concurrent_agents == 20
    assert switched.load_envelope_state.overload_samples == 1
    restored = update(switched, 11.0, 240_000)
    assert restored.effective_concurrent_agents == 20
    assert restored.load_envelope_state.overload_samples == 1
  end

  test "fleet alerts report PSI, and low-pressure recovery is not mistaken for starvation" do
    Publisher.set_tracked_fn(fn _ -> true end)
    :ok = Exchange.subscribe("system.fleet.capacity.starved")
    ready = [%Issue{id: "ready", identifier: "repo#ready", title: "ready", state: "todo"}]
    state = dispatch(%State{poll_interval_ms: 5_000, max_concurrent_agents: 20, effective_concurrent_agents: 5}, probes(25.0), 60_000)
    waiting = IssueSync.sync_fleet_capacity_starved_alert(state, ready, 1_000)
    alerted = IssueSync.sync_fleet_capacity_starved_alert(waiting, ready, 6_000)
    assert alerted.fleet_capacity_starvation.alert_active
    assert_received {:event, %{topic: "system.fleet.capacity.starved"} = event}
    assert event["reason"] =~ "CPU PSI some avg60 (%)=25.0/10.0"
    assert event["reason"] =~ "binding constraint=CPU PSI gate"

    recovered = %{
      state
      | capacity_hold: nil,
        dispatch_capacity_constraints: [],
        dispatch_capacity_sample: probes(2.0),
        running: Map.new(1..5, fn id -> {"active#{id}", %{control: %{status: :working}}} end)
    }

    quiet = IssueSync.sync_fleet_capacity_starved_alert(recovered, ready, 1_000)
    assert quiet.fleet_capacity_starvation.since_ms == nil
  end

  test "lifecycle seeds PSI ramp when the fallback target is disabled" do
    path = Workflow.workflow_file_path()
    write_workflow_file_atomic!(path, String.replace(File.read!(path), "agent:\n", "agent:\n  target_load_average: null\n"))
    :ok = Aiur.WorkflowStore.force_reload()
    pid = start_supervised!({Orchestrator, name: nil, initial_poll?: false})
    initial = :sys.get_state(pid)
    assert initial.effective_concurrent_agents == 1
    assert update(initial, 15.0, 60_000).effective_concurrent_agents == 1
    assert DispatchPolicy.initial_load_envelope_limit(%{target_load_average: nil, target_cpu_pressure: nil}) == nil
  end

  test "a timed-out PSI transition cannot lend its overload streak to load fallback" do
    initial = %State{max_concurrent_agents: 20, effective_concurrent_agents: 20}
    two = initial |> dispatch(probes(11.0), 60_000) |> dispatch(probes(11.0), 120_000)
    assert two.load_envelope_state.overload_samples == 2
    timeout = Map.merge(probes(11.0), %{cpu_pressure: :unavailable, load: :unavailable, target: 1.0, sampled_at_ms: nil, sample_id: nil})
    unavailable = Dispatcher.maybe_choose_under_load(two, [], fn current, _ -> current end, now_ms: 180_000, admission_probes_fun: fn -> timeout end)
    assert unavailable.load_envelope_state.overload_samples == 0
    fallback = dispatch(unavailable, %{probes(11.0) | cpu_pressure: :unavailable, target: 1.0}, 240_000)
    assert fallback.effective_concurrent_agents == 20
    assert fallback.load_envelope_state.overload_samples == 1
  end

  test "the exact PSI recovery boundary reports the adaptive cap as stalled" do
    state = %State{poll_interval_ms: 5_000, max_concurrent_agents: 20, effective_concurrent_agents: 5}

    sampled =
      Dispatcher.maybe_choose_under_load(state, [], fn current, _ -> current end, now_ms: 60_000, admission_probes_fun: fn -> Map.merge(probes(8.0), %{sampled_at_ms: 60_000, sample_id: 60_000}) end)

    sampled = %{sampled | running: Map.new(1..5, fn id -> {"active#{id}", %{control: %{status: :working}}} end)}
    ready = [%Issue{id: "ready", identifier: "repo#ready", title: "ready", state: "todo"}]
    stalled = IssueSync.sync_fleet_capacity_starved_alert(sampled, ready, 1_000)
    assert stalled.fleet_capacity_starvation.since_ms == 1_000
    Publisher.set_tracked_fn(fn _ -> true end)
    :ok = Exchange.subscribe("system.fleet.capacity.starved")
    alerted = IssueSync.sync_fleet_capacity_starved_alert(stalled, ready, 6_000)
    assert alerted.fleet_capacity_starvation.alert_active
    assert_received {:event, %{topic: "system.fleet.capacity.starved"} = event}
    assert event["reason"] =~ "binding constraint=adaptive envelope"
  end

  defp stale_state do
    %State{
      max_concurrent_agents: 6,
      effective_concurrent_agents: 1,
      load_envelope_state: %{last_decrease_ms: 1_000, bootstrap_complete?: true, signal: :cpu_pressure, hold_since_ms: 0}
    }
  end

  defp stale_update(state, now), do: PressureAdmission.update(state, probes(4.4), now, true, false)

  test "a stale sample with work waiting stops holding the envelope after the cooldown (#8676)" do
    held = stale_update(stale_state(), 30_000)
    assert held.effective_concurrent_agents == 1

    grown = stale_update(stale_state(), 60_000)
    assert grown.effective_concurrent_agents == 2
  end

  test "a stale sample never reports the target band (#8676)" do
    for now <- [30_000, 60_000] do
      reason = stale_update(stale_state(), now).load_envelope_state.hold_reason
      assert reason =~ "waiting for a fresh CPU pressure sample"
      refute reason =~ "target band"
    end
  end

  defp update(state, pressure, now), do: PressureAdmission.update(state, probes(pressure), now, true, true)

  defp dispatch(state, probes, now) do
    Dispatcher.maybe_choose_under_load(state, [], fn current, _ -> %{current | running: %{"selected" => %{}}} end,
      now_ms: now,
      admission_probes_fun: fn -> Map.merge(probes, %{sampled_at_ms: now, sample_id: now}) end
    )
  end

  defp probes(pressure) do
    %{
      cpu_pressure: %{avg10: pressure, avg60: pressure},
      pressure_threshold: 20.0,
      pressure_target: 10.0,
      memory_mb: 8192,
      memory_threshold_mb: 4096,
      fd_sample: :unavailable,
      runnable: 99,
      run_queue_threshold: 1.0,
      schedulers: 16,
      load: 99.0,
      load_threshold: 1.5,
      target: nil,
      cpu_snapshot: :unavailable,
      cpu_headroom: :unavailable,
      build_status: %{enabled?: true, capacity: 4, active: 4, queued: 10},
      provider_backends: [],
      queued_demand?: true
    }
  end

  defp restore_app_env(key, nil), do: Application.delete_env(:aiur, key)
  defp restore_app_env(key, value), do: Application.put_env(:aiur, key, value)
end
