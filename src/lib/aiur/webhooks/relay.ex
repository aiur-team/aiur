defmodule Aiur.Webhooks.Relay do
  @moduledoc "Queues verified GitHub deliveries and retries unacknowledged gateway sends within a bounded window."

  use GenServer

  alias Aiur.Gateway.Registry
  alias Aiur.Project.Context
  alias Aiur.Webhooks.{ModeRegistry, RelayTransport}

  @tick_ms 250
  @max_jobs 512
  @max_bytes 64 * 1024 * 1024
  @max_peer_bytes 32 * 1024 * 1024

  @type delivery :: %{repo: String.t(), body: binary(), headers: [{String.t(), String.t()}], received_at: integer()}

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts, name: opts[:name] || __MODULE__)

  @spec offer(delivery(), GenServer.server()) :: :ok
  def offer(delivery, server \\ __MODULE__), do: GenServer.cast(server, {:offer, delivery})

  @impl true
  def init(opts) do
    Process.send_after(self(), :tick, @tick_ms)

    {:ok,
     %{
       jobs: %{},
       next: 1,
       bytes: 0,
       bytes_by_peer: %{},
       targets: Keyword.get(opts, :targets, &targets/1),
       record: Keyword.get(opts, :record, &record_ingress_delivery/1),
       send: Keyword.get(opts, :send, &RelayTransport.send_delivery/2),
       clock: Keyword.get(opts, :clock, fn -> System.system_time(:millisecond) end)
     }}
  end

  @impl true
  def handle_cast({:offer, delivery}, state) do
    size = byte_size(delivery.body)
    state.record.(delivery)
    peers = state.targets.(delivery.repo) |> Enum.uniq()
    {:noreply, enqueue(state, peers, delivery, size)}
  end

  @impl true
  def handle_info(:tick, state) do
    Process.send_after(self(), :tick, @tick_ms)
    {:noreply, dispatch(state)}
  end

  def handle_info({ref, {id, acknowledged?}}, state) when is_reference(ref) do
    Process.demonitor(ref, [:flush])
    {:noreply, if(acknowledged?, do: remove(state, id), else: release(state, id))}
  end

  def handle_info({:DOWN, ref, :process, _pid, _reason}, state) do
    case Enum.find(state.jobs, fn {_id, job} -> job.ref == ref end) do
      {id, _job} -> {:noreply, release(state, id)}
      nil -> {:noreply, state}
    end
  end

  defp enqueue(state, peers, delivery, size) do
    Enum.reduce(peers, state, &enqueue_peer(&2, &1, delivery, size))
  end

  defp enqueue_peer(state, peer, delivery, size) do
    peer_bytes = Map.get(state.bytes_by_peer, peer, 0) + size

    if map_size(state.jobs) < @max_jobs and state.bytes + size <= @max_bytes and peer_bytes <= @max_peer_bytes do
      job = %{peer: peer, delivery: delivery, attempted: 0, ref: nil, size: size}

      %{state | jobs: Map.put(state.jobs, state.next, job), next: state.next + 1, bytes: state.bytes + size, bytes_by_peer: Map.put(state.bytes_by_peer, peer, peer_bytes)}
    else
      state
    end
  end

  defp dispatch(%{jobs: jobs} = state) when map_size(jobs) == 0, do: state

  defp dispatch(state) do
    now = state.clock.()
    Enum.reduce(actions(state.jobs, now), state, &apply_action(&2, &1, now))
  end

  defp actions(jobs, now) do
    args =
      jobs
      |> Enum.sort()
      |> Enum.map(fn {id, job} ->
        "#{id}:#{job.peer}:#{job.delivery.received_at}:#{job.attempted}:#{if(job.ref, do: 1, else: 0)}"
      end)

    case System.cmd(Application.app_dir(:aiur, "priv/webhook-replay"), [Integer.to_string(now) | args]) do
      {output, 0} -> String.split(output, "\n", trim: true)
      _failure -> []
    end
  rescue
    ErlangError -> []
  end

  defp apply_action(state, "expire " <> id, _now), do: remove(state, String.to_integer(id))

  defp apply_action(state, "send " <> raw_id, now) do
    id = String.to_integer(raw_id)
    job = Map.fetch!(state.jobs, id)
    send = state.send
    task = Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn -> {id, approved_target?(state.targets, job) and send.(job.peer, job.delivery) == :ok} end)
    put_in(state.jobs[id], %{job | attempted: now, ref: task.ref})
  end

  defp approved_target?(targets, job), do: job.peer in targets.(job.delivery.repo)

  defp remove(state, id) do
    {job, jobs} = Map.pop(state.jobs, id)
    peer_bytes = Map.fetch!(state.bytes_by_peer, job.peer) - job.size
    by_peer = if peer_bytes == 0, do: Map.delete(state.bytes_by_peer, job.peer), else: Map.put(state.bytes_by_peer, job.peer, peer_bytes)
    %{state | jobs: jobs, bytes: state.bytes - job.size, bytes_by_peer: by_peer}
  end

  defp release(state, id), do: put_in(state.jobs[id].ref, nil)

  defp record_ingress_delivery(delivery) do
    # The local consumer records local deliveries. The ingress may also receive
    # for repositories hosted exclusively on peers, with no local consumer.
    if remote_repo?(delivery.repo) do
      with {:ok, settings} <- Context.without(&Aiur.Config.settings/0),
           true <- Enum.any?(settings.webhooks.repos, &(String.downcase(&1) == delivery.repo)) do
        Aiur.Webhooks.record_delivery(delivery.repo, at: DateTime.from_unix!(delivery.received_at, :millisecond))
      end
    end
  end

  defp remote_repo?(repo) do
    Aiur.Project.Registry.project(repo) == nil and
      Context.without(fn -> String.downcase(Aiur.Tracker.project_identity() || "") end) != repo and
      Process.whereis(ModeRegistry) != nil
  end

  defp targets(repo) do
    with {:ok, %{instances: entries, last_error: nil}} <- Registry.get(),
         {:ok, settings} <- Context.without(&Aiur.Config.settings/0) do
      settings.webhooks.relay_targets
      |> peers_for_repo(repo)
      |> Enum.filter(&is_binary(entries[&1]["gateway_id"]))
    else
      _unavailable -> []
    end
  end

  defp peers_for_repo(targets, repo) do
    for {key, peers} <- targets, String.downcase(key) == repo, peer <- peers, do: peer
  end
end
