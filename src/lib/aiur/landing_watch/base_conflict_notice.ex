defmodule Aiur.LandingWatch.BaseConflictNotice do
  @moduledoc """
  Tells a worker when a base branch move makes its in-progress or rework branch conflict.

  A draft PR is written under one of those two states. Waiting tickets (ci-wait,
  human-review) stay with the CI poll's conflict confirmation and the landing watcher.
  Git runs in a task, off this server and the orchestrator, with no GitHub API reads.
  """
  use GenServer
  require Logger

  alias Aiur.{AgentChat, Config, Events, Orchestrator, Project}
  alias Aiur.Events.BranchRefStore
  alias Aiur.LandingWatch.ConflictUpdate
  alias Aiur.Orchestrator.DispatchPolicy

  @states ["in-progress", "rework"]
  @debounce_ms 2_000
  @listed_files 20

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []) do
    GenServer.start_link(__MODULE__, Project.carry(opts), name: Keyword.get_lazy(opts, :name, fn -> Project.via(__MODULE__) end))
  end

  @impl true
  def init(opts) do
    Project.adopt(opts)
    base = Keyword.get_lazy(opts, :base, &Config.base_branch/0)
    exchange = Keyword.get_lazy(opts, :exchange, &Events.exchange_server/0)
    Enum.each(["system.#{base}.branch.push", "system.pr.merged", "ticket.*.pr.merged"], &Events.subscribe(&1, exchange))
    {:ok, %{base: base, opts: opts, sent: MapSet.new(), task: nil, timer: nil, dirty?: false}}
  end

  @impl true
  def handle_info({:event, _event}, state), do: {:noreply, schedule(state)}

  def handle_info(:check, %{task: nil} = state) do
    %{base: base, opts: opts, sent: sent} = state
    task = Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn -> check(base, sent, opts) end)
    {:noreply, %{state | task: task, timer: nil}}
  end

  # A base move during a running check needs one more pass.
  def handle_info(:check, state), do: {:noreply, %{state | timer: nil, dirty?: true}}

  def handle_info({ref, sent}, %{task: %{ref: ref}} = state) do
    Process.demonitor(ref, [:flush])
    {:noreply, finish(%{state | sent: sent})}
  end

  def handle_info({:DOWN, ref, :process, _pid, reason}, %{task: %{ref: ref}} = state) do
    Logger.warning("base conflict check failed: #{inspect(reason)}")
    {:noreply, finish(state)}
  end

  def handle_info(_message, state), do: {:noreply, state}

  defp finish(state) do
    :telemetry.execute([:aiur, :base_conflict_notice, :check, :stop], %{}, %{server: self()})
    state = %{state | task: nil}
    if state.dirty?, do: schedule(%{state | dirty?: false}), else: state
  end

  defp schedule(%{timer: nil} = state),
    do: %{state | timer: Process.send_after(self(), :check, Keyword.get(state.opts, :debounce_ms, @debounce_ms))}

  defp schedule(state), do: state

  # Returns the (ticket, base commit) pairs already told, including this pass.
  defp check(base, sent, opts) do
    case Keyword.get(opts, :status_fun, &Orchestrator.status/0).() do
      rows when is_list(rows) ->
        rows |> Enum.filter(&live?/1) |> Enum.reduce(sent, &check_ticket(&1, base, &2, opts))

      unavailable ->
        Logger.warning("base conflict check skipped: worker status #{inspect(unavailable)}")
        sent
    end
  end

  # Paused and retrying rows are left alone: a message must not wake a held worker.
  defp live?(%{state: :running, identifier: id, workspace_path: path, tracker_state: state}) when is_binary(id) and is_binary(path) and is_binary(state),
    do: DispatchPolicy.state_slug(state) in @states

  defp live?(_row), do: false

  defp check_ticket(%{identifier: id} = row, base, sent, opts) do
    refs = "refs/aiur/conflict/ticket/" <> Base.encode16(:crypto.hash(:sha256, row.workspace_path), case: :lower)

    with {:ok, head} <- head_source(row, opts),
         {:ok, base_sha, [_ | _] = files} <- ConflictUpdate.dry_merge(refs, base, head, opts),
         false <- MapSet.member?(sent, {id, base_sha}),
         {:ok, _request} <- send_notice(id, base, base_sha, files, opts) do
      MapSet.put(sent, {id, base_sha})
    else
      {:error, reason} ->
        Logger.warning("base conflict check for #{id} failed: #{inspect(reason)}")
        sent

      _clean_or_already_told ->
        sent
    end
  end

  # A remote worker's checkout is not on this host, so its last pushed ref stands in.
  defp head_source(%{worker_host: host, identifier: id}, opts) when is_binary(host) do
    case Keyword.get(opts, :branch_ref_fun, &BranchRefStore.latest/1).(id) do
      %{ref: "refs/" <> _ = ref} -> {:ok, {:remote, ref}}
      %{ref: branch} -> {:ok, {:remote, "refs/heads/" <> branch}}
      nil -> :not_pushed
    end
  end

  defp head_source(%{workspace_path: path}, _opts), do: {:ok, {:checkout, path}}

  # The message id also deduplicates the pair in the durable queue across restarts.
  defp send_notice(id, base, base_sha, files, opts) do
    send_fun = Keyword.get(opts, :send_fun, &AgentChat.send/3)
    send_fun.(id, notice(base, base_sha, files), message_id: "base-conflict-#{id}-#{base_sha}")
  end

  defp notice(base, base_sha, files) do
    {listed, rest} = Enum.split(files, @listed_files)
    more = if rest == [], do: "", else: "\n- and #{length(rest)} more"

    "`#{base}` moved to #{base_sha} and your branch now conflicts with it in:\n" <>
      Enum.map_join(listed, "\n", &"- #{&1}") <>
      more <> "\nRebase onto `#{base}` (or merge it) and resolve these before you open or hand back a pull request."
  end
end
