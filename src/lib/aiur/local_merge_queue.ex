defmodule Aiur.LocalMergeQueue do
  @moduledoc "Supervises per-project, per-lane local merge tasks independently of the publisher."

  use GenServer
  require Logger

  alias Aiur.{Config, Project}
  alias Aiur.LandingWatch.Observer
  alias Aiur.LocalMergeQueue.{Admission, Publisher, Worker}

  @interval_ms 60_000
  @max_lanes 4

  @spec enabled?() :: boolean()
  def enabled? do
    case Config.settings() do
      {:ok, settings} -> enabled?(settings)
      _ -> false
    end
  end

  @spec enabled?(map()) :: boolean()
  def enabled?(%{tracker: %{kind: "github"}, merge_policy: %{ci: "external", local_queue: queue}}), do: is_map(queue)
  def enabled?(_settings), do: false

  @doc false
  @spec child() :: module() | nil
  def child, do: if(enabled?(), do: __MODULE__)

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, Project.carry(opts), name: Keyword.get(opts, :name, Project.via(__MODULE__)))
  end

  @impl true
  def init(opts) do
    Project.adopt(opts)
    Process.flag(:trap_exit, true)
    send(self(), :poll)
    {:ok, %{opts: opts, poll: nil, publisher: nil, lanes: %{}, failed: %{}}}
  end

  @impl true
  def handle_info(:poll, state) do
    Process.send_after(self(), :poll, Keyword.get(state.opts, :interval_ms, @interval_ms))
    next = if state.poll, do: state, else: %{state | poll: task(state.opts, fn -> scan(state.opts) end)}
    {:noreply, next}
  end

  def handle_info({ref, result}, state) when is_reference(ref) do
    Process.demonitor(ref, [:flush])
    {:noreply, finish(state, ref, result)}
  end

  def handle_info({:DOWN, ref, :process, _pid, reason}, state) do
    Logger.warning("Local merge queue task exited: #{inspect(reason)}")
    {:noreply, finish(state, ref, {:error, :task_exited})}
  end

  def handle_info({:EXIT, _pid, _reason}, state), do: {:noreply, state}

  defp finish(%{poll: %{ref: ref}} = state, ref, {:ok, settings, root, plans}) do
    state = %{state | poll: nil, failed: retain_failures(state.failed, plans)}
    state |> start_publisher(settings, root) |> start_lanes(settings, root, plans)
  end

  defp finish(%{poll: %{ref: ref}} = state, ref, result) do
    log_error(result)
    %{state | poll: nil}
  end

  defp finish(%{publisher: %{ref: ref}} = state, ref, result) do
    log_error(result)
    %{state | publisher: nil}
  end

  defp finish(state, ref, result) do
    case Enum.find(state.lanes, fn {_lane, task} -> task.ref == ref end) do
      {lane, _} ->
        state = %{state | lanes: Map.delete(state.lanes, lane)}
        lane_result(state, result)

      nil ->
        state
    end
  end

  defp lane_result(state, {:failed, entry}), do: put_in(state.failed[entry.number], entry)

  defp lane_result(state, {:landed, pr}) do
    Logger.info("Local merge queue landed PR ##{pr}")
    state
  end

  defp lane_result(state, result) do
    log_error(result)
    state
  end

  defp scan(opts) do
    with {:ok, settings} <- Admission.settings(opts),
         true <- enabled?(settings) and Admission.operational?(opts),
         {:ok, root} <- root(opts),
         {:ok, observations} <- Keyword.get(opts, :observe_fun, &Observer.observe/1).(opts) do
      {:ok, settings, root, queue(observations, settings, opts)}
    else
      {:error, _} = error -> error
      _ -> :hold
    end
  end

  defp root(opts) do
    with {:ok, root} <- Keyword.get(opts, :state_dir_fun, &Project.state_dir/0).() do
      path = Path.join(root, "local-merge-queue")
      with :ok <- File.mkdir_p(path), :ok <- File.chmod(path, 0o700), do: {:ok, path}
    end
  end

  defp queue(observations, settings, opts) do
    for %{state: "OPEN", base: base, draft?: false} = entry <- observations,
        base == settings.tracker.base_branch,
        labels = for(%{"name" => name} <- entry.rest["labels"] || [], do: name),
        {:ok, plan} <- [Admission.plan(%{labels: labels}, settings, opts)],
        do: {entry, plan}
  end

  defp retain_failures(failed, plans) do
    Map.take(failed, Enum.map(plans, fn {entry, _plan} -> entry.number end))
  end

  defp start_lanes(state, settings, root, plans) do
    plans
    |> Enum.reject(fn {entry, plan} -> state.failed[entry.number] == Worker.failure_key(entry, plan) end)
    |> Enum.sort_by(fn {entry, _plan} -> entry.number end)
    |> Enum.group_by(fn {_entry, plan} -> plan.lane end)
    |> Enum.sort_by(fn {_lane, [{entry, _plan} | _]} -> entry.number end)
    |> Enum.reduce(state, &start_lane(&1, &2, settings, root))
  end

  defp start_lane({lane, entries}, state, settings, root) do
    if map_size(state.lanes) < @max_lanes and not Map.has_key?(state.lanes, lane) do
      task = task(state.opts, fn -> run_lane(entries, settings, root, state.opts) end)
      put_in(state.lanes[lane], task)
    else
      state
    end
  end

  defp run_lane(entries, settings, root, opts) do
    [{_first, plan} | _] = entries
    Worker.run(Enum.map(entries, &elem(&1, 0)), plan, settings, root, opts)
  end

  defp start_publisher(%{publisher: nil} = state, settings, root) do
    active = Map.keys(state.lanes) |> MapSet.new()
    receipts = Publisher.pending(root)
    %{state | publisher: task(state.opts, fn -> Publisher.drain(receipts, settings, active, state.opts) end)}
  end

  defp start_publisher(state, _settings, _root), do: state

  defp task(opts, fun) do
    project = Project.Context.current()
    Task.Supervisor.async(Keyword.get(opts, :task_supervisor, Aiur.TaskSupervisor), fn -> Project.Context.with_project(project, fun) end)
  end

  defp log_error({:error, reason}), do: Logger.warning("Local merge queue unavailable: #{inspect(reason)}")
  defp log_error(_), do: :ok
end
