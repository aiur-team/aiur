# V0 diagnostic only. Run as a standalone Elixir script, never inside a daemon.
# Supply just the configuration and slot facts needed by the two V0 policies.
if Code.ensure_loaded?(Aiur.Config), do: raise("Run outside the application")

defmodule Aiur.Config do
  def load_cooldown_seconds, do: 60
  def load_ramp_step, do: 1
  def load_resume_max_age_seconds, do: 0
end

defmodule Aiur.Orchestrator.Slots do
  def max_concurrent_agent_limit(state), do: state.max_concurrent_agents
  def used_slots(state), do: state.occupied
end

defmodule Aiur.Orchestrator.State do
  defstruct [:load_envelope_state, :effective_concurrent_agents]
end

base = Path.expand("../../../../../src/lib/aiur", __DIR__)
Code.compiler_options(no_warn_undefined: :all)

for file <-
      ~w(sustained_load envelope_resume pressure_admission resource_envelope resource_readings) do
  Code.require_file("orchestrator/#{file}.ex", base)
end

Code.require_file("system_load.ex", base)
{:ok, _} = Task.Supervisor.start_link(name: Aiur.TaskSupervisor)

alias Aiur.Orchestrator.{PressureAdmission, ResourceEnvelope, ResourceReadings}

initial = %{
  max_concurrent_agents: 10,
  effective_concurrent_agents: 10,
  occupied: 4,
  load_envelope_state: %{last_decrease_ms: nil, bootstrap_complete?: true}
}

cpu = fn values ->
  values
  |> Enum.with_index(1)
  |> Enum.scan(initial, fn {psi, poll}, state ->
    probes = %{
      cpu_pressure: %{avg60: psi},
      pressure_target: 10.0,
      schedulers: 8,
      cpu_snapshot: nil,
      build_gate: %{capacity: 4, active: 4}
    }

    PressureAdmission.update(state, probes, poll * 30_000, true, true)
  end)
  |> Enum.map(& &1.effective_concurrent_agents)
end

# Sample through V0's real build/provider classification. Supply the host,
# gate and provider as fixtures, no OS probes, provider calls or builds.
agent = %{target_cpu_pressure: 10.0, min_free_memory_mb: 1024, cgroup_memory_threshold: 0.8}
host = %{cpu: %{avg10: 2.0}, memory: %{avg10: 0.0}, available_mb: 8192, cgroup: :healthy}

step = fn {cap, prior}, {time, active, budget} ->
  sample =
    ResourceReadings.sample(agent,
      host: host,
      build_status: fn -> %{enabled?: true, capacity: 4, active: active} end,
      provider_energy: fn -> %{freshness: "fresh", level: budget, age_ms: 0} end
    )

  ResourceEnvelope.step(
    prior,
    cap,
    10,
    :configured_cap,
    sample.resource_readings,
    {time, 60_000, 60_000},
    true
  )
end

start = {10, ResourceEnvelope.boot()}
{5, %{binding: %{signal: :build_gate, condition: :pressure}}} = full = step.(start, {0, 4, 1.0})
^full = step.(full, {0, 4, 1.0})
{2, _} = step.(full, {30_000, 4, 1.0})
{5, %{binding: %{signal: :build_gate, condition: :busy}}} = busy = step.(full, {30_000, 1, 1.0})
{5, _} = clear = step.(busy, {60_000, 0, 1.0})
{6, _} = step.(clear, {120_000, 0, 1.0})
{5, %{binding: %{signal: :provider_budget}}} = step.(start, {0, 0, 0.05})
{10, _} = step.(start, {0, 0, 1.0})
[10, 10, 10] = cpu.([2.0, 2.0, 2.0])
[10, 10, 5, 6] = cpu.([11.0, 11.0, 11.0, 2.0])
IO.puts("V0 CPU, builds full: low 10/10/10, sustained then low 10/10/5/6")
IO.puts("V0 opt-in, low CPU: full 10→5→2, duplicate ignored, partial holds 5, clear 5→6")
IO.puts("V0 opt-in, no builds: funded 10, low provider budget 5")
