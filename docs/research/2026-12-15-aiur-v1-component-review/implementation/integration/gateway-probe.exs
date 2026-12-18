# Run in a fresh VM from a trusted V0 checkout. No daemon, real launches or OS limit changes.
Code.compiler_options(no_warn_undefined: :all)
base = Path.expand("../../../../../src/lib/aiur", __DIR__)

for path <-
      ~w(system_pressure system_cgroup config/capacity_settings gateway/allocation gateway/capacity) do
  Code.require_file(path <> ".ex", base)
end

alias Aiur.Gateway.{Allocation, Capacity}
alias Aiur.Config.CapacitySettings

# Exercise the caller, including the refusal before all ten grants have been claimed.
{:ok, pid} =
  Capacity.start_link(
    ceiling: 10,
    projects: %{"a" => nil, "b" => nil},
    priorities: %{"a" => 1, "b" => 2}
  )

try do
  :ok = Capacity.report_demand("a", 20)
  :ok = Capacity.report_demand("b", 20)
  {:error, :yielded} = Capacity.acquire("b", 1)
  for id <- 1..10, do: :ok = Capacity.acquire("a", id)
  :ok = Capacity.acquire("a", 1)
  {:error, :machine_full} = Capacity.acquire("b", 1)
  %{held: 10, projects: held} = Capacity.snapshot()
  %{"a" => 10, "b" => 0} = Map.new(held, &{&1.id, &1.held})
  IO.puts("Broker with priority A before B and 20 ready each: 10/0")
after
  GenServer.stop(pid)
end

# Only this separate helper takes weights. The broker has no such setting.
a = {"a", :none}
b = {"b", :none}

allocate = fn ready ->
  demand = %{a => %{ready: ready, promoted: 0}, b => %{ready: 20, promoted: 0}}
  Allocation.allocate(10, demand, [a, b], %{}, %{}, %{"a" => 7, "b" => 3}, %{})
end

true = allocate.(20) == %{a => 7, b => 3}
true = allocate.(1) == %{a => 1, b => 9}
IO.puts("Weighted helper alone (7:3): 7/3, then 1/9 with one A ready")

# Synthetic cgroup v2 files. The ordinary parent is neither the leaf nor aiur.slice.
gib = 1_073_741_824
5 = CapacitySettings.default_max_concurrent_agents(8, 20 * gib)
10 = CapacitySettings.default_max_concurrent_agents(8, 40 * gib)
IO.puts("Eight CPU equivalents at 20 and 40 GiB: default ceilings 5 and 10")

parent =
  Path.join(
    System.tmp_dir!(),
    "aiur-cgroup-#{System.pid()}-#{System.unique_integer([:positive])}"
  )

leaf = Path.join(parent, "worker")
File.mkdir!(parent)

try do
  File.mkdir!(leaf)

  for {dir, cpus, max_gib, used_gib} <- [{leaf, 8, 40, 1}, {parent, 2, 8, 7}] do
    for {file, value} <- %{
          "cpu.max" => "#{cpus * 100_000} 100000",
          "cpu.pressure" => "some avg10=1.00 avg60=1.00 avg300=1.00 total=100",
          "memory.high" => "max",
          "memory.max" => max_gib * gib,
          "memory.current" => used_gib * gib,
          "memory.stat" => "inactive_file 0"
        },
        do: File.write!(Path.join(dir, file), "#{value}\n")
  end

  read = fn dir ->
    Application.put_env(:aiur, :cgroup_root_override, dir)

    {CapacitySettings.default_max_concurrent_agents(),
     Aiur.SystemCgroup.dispatch_headroom(10.0, 0.8)}
  end

  {10, :healthy} = read.(leaf)
  {2, :pressure} = read.(parent)
  IO.puts("Same tree, selected child: 10 healthy. Selected parent: 2 pressure.")
after
  Application.delete_env(:aiur, :cgroup_root_override)
  File.rm_rf!(parent)
end
