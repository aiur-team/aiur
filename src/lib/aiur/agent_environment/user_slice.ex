defmodule Aiur.AgentEnvironment.UserSlice do
  @moduledoc "Keeps per-project CPU weights current and wraps local workers in user scopes."
  use GenServer

  require Logger

  alias Aiur.Config
  alias Aiur.Project.Context

  @state_key {__MODULE__, :weights}
  @retry_ms 60_000
  @ready_timeout_ms 1_000
  @command_timeout_ms 5_000
  @scope_args ["--user", "--scope", "--quiet", "--collect", "--expand-environment=no"]

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts, name: __MODULE__)

  @spec report(String.t(), pos_integer()) :: :ok
  def report(id, weight) when is_binary(id) and is_integer(weight) and weight > 0, do: call({:report, id, weight})

  @spec forget(String.t()) :: :ok
  def forget(id) when is_binary(id), do: call({:forget, id})

  @spec wrap(String.t(), [String.t()]) :: {String.t(), [String.t()]}
  def wrap(executable, args) do
    with {:unix, :linux} <- :os.type(),
         id when is_binary(id) <- Context.current_id(),
         {pid, runner, weights} when is_pid(pid) and is_binary(runner) <- :persistent_term.get(@state_key, nil),
         true <- Process.alive?(pid) and File.regular?(runner),
         :ok <- ensure_weight(id, weights),
         :ok <- ready(),
         {^pid, ^runner, updated} when is_map_key(updated, id) <- :persistent_term.get(@state_key, nil),
         true <- Process.alive?(pid) and File.regular?(runner) do
      {runner, @scope_args ++ ["--slice=#{unit(id)}", "--", executable | args]}
    else
      _ -> {executable, args}
    end
  end

  defp ensure_weight(id, weights) when is_map_key(weights, id), do: :ok

  defp ensure_weight(id, _weights) do
    weight =
      case Config.settings() do
        {:ok, %{build_queue: %{project_effort_weight: n}}} when is_integer(n) and n > 0 -> n
        _ -> 1
      end

    report(id, weight)
  end

  defp call(request) do
    if Process.whereis(__MODULE__), do: GenServer.call(__MODULE__, request, 1_000), else: :ok
  catch
    :exit, _ -> :ok
  end

  defp ready do
    GenServer.call(__MODULE__, :ready, @ready_timeout_ms)
  catch
    :exit, _ -> :unavailable
  end

  @impl true
  def init(_opts) do
    state = %{
      runner: System.find_executable("systemd-run"),
      systemctl: System.find_executable("systemctl"),
      true_command: System.find_executable("true"),
      availability: :unknown,
      weights: %{},
      port: nil,
      timer: nil,
      current: nil,
      queue: [],
      dirty?: false,
      failed?: true,
      attempted_at: nil,
      waiters: []
    }

    publish(state)
    {:ok, state}
  end

  @impl true
  def handle_call({:report, id, weight}, _from, state) do
    changed? = state.weights[id] != weight
    state = %{state | weights: Map.put(state.weights, id, weight)}
    publish(state)
    now = System.monotonic_time(:millisecond)
    due? = is_nil(state.attempted_at) or now - state.attempted_at >= @retry_ms
    update? = due? or (changed? and state.availability != :unavailable)
    {:reply, :ok, if(update?, do: update(state, now), else: state)}
  end

  def handle_call({:forget, id}, _from, state) do
    state = %{state | weights: Map.delete(state.weights, id)}
    publish(state)
    now = System.monotonic_time(:millisecond)
    due? = is_nil(state.attempted_at) or now - state.attempted_at >= @retry_ms
    {:reply, :ok, if(state.availability != :unavailable or due?, do: update(state, now), else: state)}
  end

  def handle_call(:ready, from, %{port: port} = state) when is_port(port), do: {:noreply, %{state | waiters: [from | state.waiters]}}
  def handle_call(:ready, _from, state), do: {:reply, if(state.failed?, do: :unavailable, else: :ok), state}

  @impl true
  def handle_info({port, {:data, _data}}, %{port: port} = state), do: {:noreply, state}

  def handle_info({port, {:exit_status, status}}, %{port: port} = state) do
    if state.timer, do: Process.cancel_timer(state.timer)
    state = %{state | port: nil, timer: nil}

    state =
      if status == 0 do
        state = if state.current == :probe, do: %{state | availability: :available}, else: state
        if state.dirty?, do: update(%{state | dirty?: false}, System.monotonic_time(:millisecond)), else: next(state)
      else
        unavailable(state, "Project CPU weight command failed")
      end

    {:noreply, finish_waiters(state)}
  end

  def handle_info({:update_timeout, port}, %{port: port} = state) do
    try do
      Port.close(port)
    rescue
      ArgumentError -> :ok
    end

    {:noreply, state |> Map.merge(%{port: nil, timer: nil}) |> unavailable("Project CPU weight command timed out") |> finish_waiters()}
  end

  def handle_info(_message, state), do: {:noreply, state}

  @impl true
  def terminate(_reason, _state) do
    :persistent_term.erase(@state_key)
    :ok
  end

  defp update(%{port: port} = state, _now) when is_port(port), do: %{state | dirty?: true}
  defp update(%{weights: weights} = state, now) when map_size(weights) == 0, do: %{state | attempted_at: now, queue: []}

  defp update(state, now) do
    if (:os.type() == {:unix, :linux} and state.runner) && state.systemctl && state.true_command do
      commands = commands(state.weights, state.systemctl)
      probe = if state.availability == :available, do: [], else: [{:probe, state.runner, @scope_args ++ ["--", state.true_command]}]
      next(%{state | queue: probe ++ commands, attempted_at: now})
    else
      %{state | availability: :unavailable, failed?: true, attempted_at: now, queue: []}
    end
  end

  defp commands(weights, systemctl) do
    max_weight = weights |> Map.values() |> Enum.max()

    weights
    |> Enum.sort_by(&elem(&1, 0))
    |> Enum.flat_map(fn {id, weight} ->
      unit = unit(id)
      normalized = max(div(weight * 10_000, max_weight), 1)

      [
        {:start, systemctl, ["--user", "start", unit]},
        {:weight, systemctl, ["--user", "set-property", "--runtime", unit, "CPUWeight=#{normalized}"]}
      ]
    end)
  end

  defp next(%{queue: []} = state), do: %{state | failed?: false, current: nil}

  defp next(%{queue: [{kind, executable, args} | rest]} = state) do
    port = Port.open({:spawn_executable, executable}, [:binary, :exit_status, :stderr_to_stdout, args: args])
    timer = Process.send_after(self(), {:update_timeout, port}, @command_timeout_ms)
    %{state | port: port, timer: timer, current: kind, queue: rest}
  rescue
    error in [ArgumentError, ErlangError] -> unavailable(state, "Could not start project CPU weight command: #{Exception.message(error)}")
  end

  defp unavailable(state, message) do
    if state.availability == :available, do: Logger.warning("#{message}; starting workers without a user scope")
    %{state | availability: :unavailable, failed?: true, queue: [], dirty?: false}
  end

  defp finish_waiters(%{port: port} = state) when is_port(port), do: state

  defp finish_waiters(state) do
    reply = if state.failed?, do: :unavailable, else: :ok
    Enum.each(state.waiters, &GenServer.reply(&1, reply))
    %{state | waiters: []}
  end

  defp publish(state), do: :persistent_term.put(@state_key, {self(), state.runner, state.weights})
  defp unit(id), do: "aiur-project-#{:crypto.hash(:sha256, id) |> Base.encode16(case: :lower)}.slice"
end
