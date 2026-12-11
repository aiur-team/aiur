defmodule Aiur.Orchestrator.QueueShare do
  @moduledoc "Connects queue-set demand and holders to a project-scoped capacity broker."

  alias Aiur.BuildQueue.Hints
  alias Aiur.Gateway.Capacity
  alias Aiur.Orchestrator.{DispatchPolicy, MachineGrant, Slots, State}
  alias Aiur.Project

  @unlisted "unlisted"

  @spec child(boolean()) :: Supervisor.child_spec() | nil
  def child(false), do: nil

  def child(true) do
    if match?({:ok, %{build_queue: %{enabled: true}}}, Aiur.Config.settings()) do
      opts = [name: server(), private_table: true, projects: %{}, ceiling: nil]
      %{id: __MODULE__, start: {Capacity, :start_link, [opts]}}
    end
  end

  @spec report(State.t(), [Aiur.Issue.t()]) :: State.t()
  def report(state, issues) do
    with snapshot when is_map(snapshot) <- Hints.sets(), true <- available?() do
      configure(state, snapshot)
      sync_groups(state, snapshot)
      {ready, backlogged} = demand(issues, state, snapshot)
      # Even a poll interval above two hours loses its share when this cap expires.
      max_age = Aiur.PollCadence.stale_after_ms(2, class: :dispatch, effective_interval_ms: state.effective_poll_interval_ms || state.poll_interval_ms, floor_ms: 120_000)

      for {id, weight} <- weights(snapshot) do
        Capacity.report_to(server(), id, Map.get(ready, id, 0), weight, MapSet.member?(backlogged, id), max_age)
      end
    end

    state
  end

  @spec sync(State.t()) :: :ok
  def sync(state) do
    with snapshot when is_map(snapshot) <- Hints.sets(), true <- available?() do
      configure(state, snapshot)
      sync_groups(state, snapshot)
    end

    :ok
  end

  @type decline :: :queue_share_full | :queue_share_group_full | :queue_share_yielded | :queue_share_broker_timeout

  @spec acquire(Aiur.Issue.t(), State.t()) :: :ok | {:error, decline()}
  def acquire(issue, state) do
    case Hints.sets() do
      snapshot when is_map(snapshot) ->
        # Preserve the existing main-fixer priority; sync still counts its slot.
        if available?() and not Aiur.MergePolicy.fixer_ticket?(issue) do
          configure(state, snapshot)
          Capacity.acquire_from(server(), group(snapshot, issue.id), issue.id) |> name_decline()
        else
          :ok
        end

      _ ->
        :ok
    end
  end

  defp name_decline(:ok), do: :ok
  defp name_decline({:error, :machine_full}), do: {:error, :queue_share_full}
  defp name_decline({:error, :project_full}), do: {:error, :queue_share_group_full}
  defp name_decline({:error, :yielded}), do: {:error, :queue_share_yielded}
  defp name_decline({:error, :broker_timeout}), do: {:error, :queue_share_broker_timeout}

  defp configure(state, snapshot) do
    ranks = Map.new(snapshot.sets, &{&1.id, &1.rank})
    last = Enum.max(Map.values(ranks), fn -> 0 end) + 1
    local_limit = Slots.effective_concurrent_agent_limit(state)
    # A shared machine may offer this project fewer slots than its local limit.
    ceiling =
      case MachineGrant.headroom() do
        :infinity -> local_limit
        free -> min(local_limit, length(MachineGrant.holder_ids(state)) + free)
      end

    Capacity.configure(server(), max(ceiling, 1), Map.put(ranks, @unlisted, last))
  end

  defp sync_groups(state, snapshot) do
    groups = Enum.group_by(MachineGrant.holder_ids(state), &group(snapshot, &1))
    Capacity.sync_all(server(), groups)
  end

  defp demand(issues, state, snapshot) do
    Enum.reduce(issues, {%{}, MapSet.new()}, fn issue, {ready, backlogged} ->
      id = group(snapshot, issue.id)

      case DispatchPolicy.dispatch_candidate_decision(issue, state) do
        :dispatch -> {Map.update(ready, id, 1, &(&1 + 1)), MapSet.put(backlogged, id)}
        {:skip, :worker_capacity} -> {ready, MapSet.put(backlogged, id)}
        _ -> {ready, backlogged}
      end
    end)
  end

  defp weights(snapshot), do: Map.new(snapshot.sets, &{&1.id, Map.get(&1, :effort_weight, 1)}) |> Map.put(@unlisted, 1)

  defp group(snapshot, id) do
    set_id = get_in(snapshot, [:members, id, :set_id])
    if Enum.any?(snapshot.sets, &(&1.id == set_id)), do: set_id, else: @unlisted
  end

  defp server, do: Project.via(__MODULE__)
  defp available?, do: is_pid(GenServer.whereis(server()))
end
