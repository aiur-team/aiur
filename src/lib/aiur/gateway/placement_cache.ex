defmodule Aiur.Gateway.PlacementCache do
  @moduledoc """
  Publishes placement settings in ETS and runs the native policy outside dispatch.
  Cold verdicts hold dispatch until a later poll. Concurrent misses share one job
  per input, including the live capacity used to rank candidates.
  """

  use GenServer

  alias Aiur.Gateway.PlacementFacts

  @refresh_ms 5_000
  @job_timeout_ms 10_000
  @max_jobs 4
  @max_results 512

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts, name: Keyword.get(opts, :name, __MODULE__))

  @spec facts(atom()) :: {:ok, map()} | :pending | :error
  def facts(cache) do
    now = System.monotonic_time(:millisecond)

    case lookup(cache, :facts) do
      {:ok, {valid_until, facts}} when valid_until >= now -> {:ok, facts}
      {:ok, _expired} -> :pending
      other -> other
    end
  end

  @spec decision(atom(), [String.t()]) :: {:ok, String.t()} | :pending | :error
  def decision(cache, args) do
    case lookup(cache, {:policy, args}) do
      :pending ->
        GenServer.cast(cache, {:evaluate, args})
        :pending

      {:ok, result} ->
        result

      :error ->
        :error
    end
  end

  @doc false
  @spec fleet(atom(), [String.t()]) :: {:ok, String.t()} | :pending | :error
  def fleet(cache, args) do
    case lookup(cache, {:fleet, args}) do
      :pending ->
        GenServer.cast(cache, {:evaluate_fleet, args})
        :pending

      {:ok, result} ->
        result

      :error ->
        :error
    end
  end

  defp lookup(cache, key) do
    case :ets.lookup(cache, key) do
      [{^key, result}] -> {:ok, result}
      [] -> :pending
    end
  rescue
    ArgumentError -> :error
  end

  @impl true
  def init(opts) do
    table = Keyword.get(opts, :name, __MODULE__)
    :ets.new(table, [:named_table, :protected, read_concurrency: true])

    state = %{
      table: table,
      jobs: %{},
      facts: Keyword.get(opts, :facts_fun, &PlacementFacts.snapshot/0),
      policy: Keyword.get(opts, :policy_fun, &run_policy/1),
      fleet_policy: Keyword.get(opts, :fleet_policy_fun, &run_fleet_policy/1),
      supervisor: Keyword.get(opts, :task_supervisor, Aiur.TaskSupervisor)
    }

    {:ok, state, {:continue, :refresh}}
  end

  @impl true
  def handle_continue(:refresh, state), do: refresh(state)

  @impl true
  def handle_cast({:evaluate, args}, state), do: evaluate(:policy, args, state)
  def handle_cast({:evaluate_fleet, args}, state), do: evaluate(:fleet, args, state)

  defp evaluate(kind, args, state) do
    if map_size(state.jobs) < @max_jobs and not :ets.member(state.table, {kind, args}) and not pending?(state.jobs, kind, args) do
      {:noreply, start_job(kind, args, state)}
    else
      {:noreply, state}
    end
  end

  defp pending?(jobs, kind, args), do: Enum.any?(jobs, fn {_ref, job} -> job.kind == kind and job.args == args end)

  defp start_job(kind, args, state) do
    policy = if kind == :fleet, do: state.fleet_policy, else: state.policy
    task = Task.Supervisor.async_nolink(state.supervisor, fn -> policy.(args) end)
    timer = Process.send_after(self(), {:timeout, task.ref}, @job_timeout_ms)
    put_in(state.jobs[task.ref], %{kind: kind, args: args, pid: task.pid, timer: timer})
  end

  @impl true
  def handle_info(:refresh, state), do: refresh(state)

  def handle_info({ref, result}, %{jobs: jobs} = state) when is_map_key(jobs, ref) do
    Process.demonitor(ref, [:flush])
    {job, jobs} = Map.pop(jobs, ref)
    Process.cancel_timer(job.timer)
    remember(result, job.kind, job.args, state)
    {:noreply, %{state | jobs: jobs}}
  end

  def handle_info({:timeout, ref}, state) do
    if job = state.jobs[ref], do: Process.exit(job.pid, :kill)
    {:noreply, state}
  end

  def handle_info({:DOWN, ref, :process, _pid, _reason}, state) do
    {job, jobs} = Map.pop(state.jobs, ref)

    if job do
      Process.cancel_timer(job.timer)
      remember(:error, job.kind, job.args, state)
    end

    {:noreply, %{state | jobs: jobs}}
  end

  defp refresh(state) do
    facts = state.facts.()
    :ets.match_delete(state.table, {{:policy, :_}, :error})
    :ets.match_delete(state.table, {{:fleet, :_}, :error})
    :ets.insert(state.table, {:facts, {System.monotonic_time(:millisecond) + 2 * @refresh_ms, facts}})
    Process.send_after(self(), :refresh, @refresh_ms)
    {:noreply, state}
  end

  defp remember(result, kind, args, state) do
    if :ets.info(state.table, :size) > @max_results do
      :ets.match_delete(state.table, {{:policy, :_}, :_})
      :ets.match_delete(state.table, {{:fleet, :_}, :_})
    end

    :ets.insert(state.table, {{kind, args}, result})
  end

  defp run_policy(args) do
    run_native("gateway-placement-policy", args)
  end

  defp run_fleet_policy(args), do: run_native("fleet-share-policy", args)

  defp run_native(name, args) do
    executable = Application.app_dir(:aiur, "priv/#{name}")

    case System.cmd(executable, args) do
      {output, 0} -> {:ok, String.trim(output)}
      _ -> :error
    end
  rescue
    _ in [ArgumentError, ErlangError] -> :error
  end
end
