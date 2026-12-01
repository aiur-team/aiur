defmodule Aiur.LocalMergeQueue do
  @moduledoc "Supervises per-project, per-lane local merge tasks independently of the publisher."

  use GenServer
  require Logger

  alias Aiur.{Config, Project}
  alias Aiur.LandingWatch.Observer
  alias Aiur.LocalMergeQueue.{Admission, Deadline, Policy, Publisher, Worker}

  @interval_ms 60_000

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

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, Project.carry(opts), name: Keyword.get(opts, :name, Project.via(__MODULE__)))
  end

  @impl true
  def init(opts) do
    Project.adopt(opts)
    Process.flag(:trap_exit, true)
    send(self(), :poll)
    {:ok, %{opts: opts, poll: nil, publisher: nil, lanes: %{}, failed: %{}, held: %{}}}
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

  defp finish(%{poll: %{ref: ref}} = state, ref, {:ok, settings, root, plans, limits}) do
    ids = Map.keys(plans)
    state = %{state | poll: nil, failed: Map.take(state.failed, ids), held: Map.take(state.held, ids)}
    state |> start_publisher(settings, root) |> start_lanes(settings, root, plans, limits)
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
      {lane, %{entry: key, hold_ms: hold_ms}} ->
        state = %{state | lanes: Map.delete(state.lanes, lane)}
        lane_result(state, key, hold_ms, result)

      nil ->
        state
    end
  end

  defp lane_result(state, _key, _hold_ms, {:failed, entry}), do: put_in(state.failed[entry.number], entry)

  defp lane_result(state, _key, _hold_ms, {:landed, pr}) do
    Logger.info("Local merge queue landed PR ##{pr}")
    %{state | held: Map.delete(state.held, pr)}
  end

  defp lane_result(state, key, hold_ms, result) do
    log_error(result)
    put_in(state.held[key.number], {key, Deadline.now(state.opts) + hold_ms})
  end

  defp scan(opts) do
    with {:ok, settings} <- Admission.settings(opts),
         true <- enabled?(settings) and Admission.operational?(opts),
         {:ok, limits} <- Policy.limits(),
         {:ok, root} <- root(opts),
         {:ok, observations} <- Keyword.get(opts, :observe_fun, &Observer.observe/1).(opts) do
      {:ok, settings, root, queue(observations, settings, opts), limits}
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
    for entry <- observations,
        Policy.observation?(entry, settings.tracker.base_branch),
        labels = for(%{"name" => name} <- entry.rest["labels"] || [], do: name),
        {:ok, plan} <- [Admission.plan(%{labels: labels}, settings, opts)],
        into: %{},
        do: {entry.number, {entry, plan}}
  end

  defp start_lanes(state, settings, root, plans, limits) do
    now = Deadline.now(state.opts)

    entries =
      for {number, {entry, plan}} <- plans,
          key = Worker.failure_key(entry, plan),
          state.failed[number] != key,
          do: {number, plan.lane, retry_at(state.held[number], key, now)}

    case Policy.merge_order(entries, Map.keys(state.lanes), now) do
      {:ok, ids} ->
        Enum.reduce(ids, state, fn id, acc -> start_lane(acc, Map.fetch!(plans, id), settings, root, limits) end)

      {:error, _} = error ->
        log_error(error)
        state
    end
  end

  defp retry_at({key, retry}, key, _now), do: retry
  defp retry_at(_stale, _key, now), do: now

  defp start_lane(state, {entry, plan}, settings, root, limits) do
    opts = Keyword.merge(state.opts, lane_deadline: Deadline.now(state.opts) + limits.lane_ms, admission_requests: limits.admission_requests)
    task = task(opts, fn -> Worker.run(entry, plan, settings, root, opts) end)
    lane = %{ref: task.ref, entry: Worker.failure_key(entry, plan), hold_ms: limits.hold_ms}
    put_in(state.lanes[plan.lane], lane)
  end

  defp start_publisher(%{publisher: nil} = state, settings, root) do
    active = Map.keys(state.lanes)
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
