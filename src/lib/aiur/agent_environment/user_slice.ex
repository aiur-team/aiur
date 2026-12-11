defmodule Aiur.AgentEnvironment.UserSlice do
  @moduledoc "Keeps per-project CPU weights current and wraps local workers in user scopes."
  use GenServer

  require Logger

  alias Aiur.Config
  alias Aiur.Project.Context

  @state_key {__MODULE__, :weights}
  @retry_ms 60_000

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
         {pid, native, weights} when is_pid(pid) <- :persistent_term.get(@state_key, nil),
         true <- Process.alive?(pid) and File.regular?(native),
         :ok <- ensure_weight(id, weights),
         :ok <- ready(),
         {^pid, ^native, updated} when is_map_key(updated, id) <- :persistent_term.get(@state_key, nil),
         true <- Process.alive?(pid) do
      {native, ["run", slug(id), "--", executable | args]}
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
    GenServer.call(__MODULE__, :ready, :infinity)
  catch
    :exit, _ -> :unavailable
  end

  @impl true
  def init(opts) do
    native = Keyword.get_lazy(opts, :native, fn -> Application.app_dir(:aiur, "priv/agent-user-slice") end)
    state = %{native: native, weights: %{}, port: nil, timer: nil, dirty?: false, failed?: false, attempted_at: nil, waiters: []}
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
    {:reply, :ok, if(changed? or due?, do: update(state, now), else: state)}
  end

  def handle_call({:forget, id}, _from, state) do
    state = %{state | weights: Map.delete(state.weights, id)}
    publish(state)
    {:reply, :ok, update(state, System.monotonic_time(:millisecond))}
  end

  def handle_call(:ready, from, %{port: port} = state) when is_port(port), do: {:noreply, %{state | waiters: [from | state.waiters]}}
  def handle_call(:ready, _from, state), do: {:reply, if(state.failed?, do: :unavailable, else: :ok), state}

  @impl true
  def handle_info({port, {:data, _data}}, %{port: port} = state), do: {:noreply, state}

  def handle_info({port, {:exit_status, status}}, %{port: port} = state) do
    if state.timer, do: Process.cancel_timer(state.timer)
    if status != 0 and not state.failed?, do: Logger.warning("Could not update project CPU weights; workers retain their current systemd weights")
    state = %{state | port: nil, timer: nil, failed?: status != 0}
    state = if(state.dirty?, do: update(%{state | dirty?: false}, System.monotonic_time(:millisecond)), else: state)
    {:noreply, finish_waiters(state)}
  end

  def handle_info({:update_timeout, port}, %{port: port} = state) do
    try do
      Port.close(port)
    rescue
      ArgumentError -> :ok
    end

    if not state.failed?, do: Logger.warning("Project CPU weight update timed out; workers retain their current systemd weights")
    state = %{state | port: nil, timer: nil, failed?: true}
    state = if(state.dirty?, do: update(%{state | dirty?: false}, System.monotonic_time(:millisecond)), else: state)
    {:noreply, finish_waiters(state)}
  end

  def handle_info(_message, state), do: {:noreply, state}

  @impl true
  def terminate(_reason, _state) do
    :persistent_term.erase(@state_key)
    :ok
  end

  defp update(%{port: port} = state, _now) when is_port(port), do: %{state | dirty?: true}
  defp update(%{weights: weights} = state, now) when map_size(weights) == 0, do: %{state | attempted_at: now}

  defp update(state, now) do
    if :os.type() == {:unix, :linux} and File.regular?(state.native) do
      port = Port.open({:spawn_executable, state.native}, [:binary, :exit_status, :stderr_to_stdout, args: ["update" | entries(state.weights)]])
      timer = Process.send_after(self(), {:update_timeout, port}, 5_000 + map_size(state.weights) * 3_000)
      %{state | port: port, timer: timer, attempted_at: now}
    else
      %{state | attempted_at: now}
    end
  rescue
    error in [ArgumentError, ErlangError] ->
      Logger.warning("Could not start project CPU weight update: #{Exception.message(error)}")
      %{state | attempted_at: now, failed?: true}
  end

  defp finish_waiters(%{port: port} = state) when is_port(port), do: state

  defp finish_waiters(state) do
    reply = if state.failed?, do: :unavailable, else: :ok
    Enum.each(state.waiters, &GenServer.reply(&1, reply))
    %{state | waiters: []}
  end

  defp publish(state), do: :persistent_term.put(@state_key, {self(), state.native, state.weights})
  defp entries(weights), do: weights |> Enum.sort_by(&elem(&1, 0)) |> Enum.map(fn {id, weight} -> "#{slug(id)}=#{weight}" end)
  defp slug(id), do: :crypto.hash(:sha256, id) |> Base.encode16(case: :lower)
end
