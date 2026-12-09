defmodule Aiur.Ownership.Fence do
  @moduledoc """
  Answers "does this agent still own its ticket?" for the `git`/`gh` guards (MPG-105).

  The daemon registers the claim (`Aiur.Ownership.ensure_owned/2` record) before an agent
  starts, keyed by the ticket's identifier, which is also the workspace directory name. A
  check compares the registered gateway, daemon and epoch with the owner ref. The ref read
  is reused for 30 s and refreshed after that; a failed read is never cached and answers
  `{:unknown, _}`, so the guard fails closed. Checks run inside this process, which makes
  concurrent checks for one ticket share a single read.

  The fence also keeps the leases of registered runs alive (#8625). Every minute it starts a
  `Aiur.Ownership.LeaseGate.heartbeat/2` task per registration, independent of tracker polling;
  the heartbeat writes only when renewal is due. If renewals keep failing, a check answers
  `{:moved, _}` once our own lease is about to expire (`Aiur.Ownership.Lease.expiring?/3`), so
  the run stops before another machine may reclaim the ticket.
  """
  use GenServer

  alias Aiur.Ownership
  alias Aiur.Ownership.{GitHubRef, Lease, LeaseGate}
  alias Aiur.Project.Context

  @max_age_ms 30_000
  @renew_interval_ms 60_000

  @type verdict :: {:ok, map()} | {:moved, map()} | {:unknown, term()}

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts, name: Keyword.get(opts, :name, __MODULE__))

  @doc """
  Records the claim an agent starts under. `issue` supplies the identifier and repository. The
  caller's project is kept with it, so a stop notice reaches that project's orchestrator.
  """
  @spec register(Aiur.Issue.t(), Ownership.Record.t(), GenServer.server()) :: :ok
  def register(issue, record, server \\ __MODULE__) do
    GenServer.call(server, {:register, to_string(issue.identifier), record, Context.current_id()})
  catch
    :exit, _ -> :ok
  end

  @doc """
  Replaces the registered claim with its renewed lease, only while the same run (same epoch) is
  still registered: a heartbeat that finishes after the run ended registers nothing.
  """
  @spec renewed(map(), Ownership.Record.t(), GenServer.server()) :: :ok
  def renewed(issue, record, server \\ __MODULE__) do
    GenServer.call(server, {:renewed, to_string(issue.identifier), record})
  catch
    :exit, _ -> :ok
  end

  @doc "The claim registered for `identifier` (kept current by lease heartbeats), or `:error`."
  @spec registered(String.t(), GenServer.server()) :: {:ok, Ownership.Record.t()} | :error
  def registered(identifier, server \\ __MODULE__) do
    GenServer.call(server, {:registered, to_string(identifier)})
  catch
    :exit, _ -> :error
  end

  @doc "The project id the claim for `identifier` was registered under (nil in single-project mode), or `:error`."
  @spec project(String.t(), GenServer.server()) :: {:ok, String.t() | nil} | :error
  def project(identifier, server \\ __MODULE__) do
    GenServer.call(server, {:project, to_string(identifier)})
  catch
    :exit, _ -> :error
  end

  @spec unregister(String.t(), GenServer.server()) :: :ok
  def unregister(identifier, server \\ __MODULE__), do: GenServer.cast(server, {:unregister, to_string(identifier)})

  @doc "Checks the agent whose workspace directory is named `identifier`."
  @spec check(String.t(), keyword()) :: verdict()
  def check(identifier, opts \\ []) do
    GenServer.call(Keyword.get(opts, :server, __MODULE__), {:check, identifier, opts}, 60_000)
  catch
    :exit, _ -> {:unknown, :fence_unavailable}
  end

  @impl true
  def init(opts) do
    interval = Keyword.get(opts, :renew_interval_ms, @renew_interval_ms)
    schedule_renewal(interval)

    {:ok,
     %{
       registered: %{},
       projects: %{},
       reads: %{},
       notified: MapSet.new(),
       read_fun: Keyword.get(opts, :read_fun, &GitHubRef.read/3),
       notify: Keyword.get(opts, :notify, &notify_orchestrator/3),
       renew_interval_ms: interval,
       renew_fun: Keyword.get(opts, :renew_fun, &renew_lease/1),
       clock: Keyword.get(opts, :clock, &DateTime.utc_now/0)
     }}
  end

  defp schedule_renewal(nil), do: :ok
  defp schedule_renewal(interval), do: Process.send_after(self(), :renew_leases, interval)

  # Runs in its own task: the heartbeat reads this fence and may write the ref.
  defp renew_lease(id), do: LeaseGate.heartbeat(%{identifier: id, labels: []})

  defp notify_orchestrator(id, epoch, project_id) do
    case GenServer.whereis(Aiur.Project.whereis(Aiur.Orchestrator, project_id)) do
      nil -> :ok
      pid -> send(pid, {:ownership_moved, id, epoch})
    end
  end

  @impl true
  def handle_call({:register, id, record, project_id}, _from, state) do
    # A new run starts unnotified, even at the same epoch as a run that was stopped.
    state = forget(state, id)
    {:reply, :ok, %{state | registered: Map.put(state.registered, id, record), projects: Map.put(state.projects, id, project_id)}}
  end

  def handle_call({:renewed, id, record}, _from, state) do
    case Map.fetch(state.registered, id) do
      {:ok, %{epoch: epoch}} when epoch == record.epoch ->
        {:reply, :ok, %{state | registered: Map.put(state.registered, id, record), reads: Map.delete(state.reads, id)}}

      _ended_or_moved ->
        {:reply, :ok, state}
    end
  end

  def handle_call({:registered, id}, _from, state), do: {:reply, Map.fetch(state.registered, id), state}

  def handle_call({:project, id}, _from, state), do: {:reply, Map.fetch(state.projects, id), state}

  def handle_call({:check, id, opts}, _from, state) do
    case Map.fetch(state.registered, id) do
      :error ->
        {:reply, {:unknown, :no_registration}, state}

      {:ok, record} ->
        now = Keyword.get_lazy(opts, :now_ms, fn -> System.monotonic_time(:millisecond) end)
        {observed, state} = observe(state, id, record, now)
        verdict = verdict(observed, record, Keyword.get_lazy(opts, :now, &DateTime.utc_now/0))
        {:reply, verdict, notify_moved(state, id, record, verdict)}
    end
  end

  # Once per {ticket, epoch}, so the orchestrator stops the run and alerts once.
  defp notify_moved(state, id, record, {:moved, _}) do
    key = {id, record.epoch}

    if MapSet.member?(state.notified, key) do
      state
    else
      notify(state, id, record.epoch)
      %{state | notified: MapSet.put(state.notified, key)}
    end
  end

  defp notify_moved(state, _id, _record, _verdict), do: state

  defp notify(%{notify: fun}, id, epoch) when is_function(fun, 2), do: fun.(id, epoch)
  defp notify(%{notify: fun, projects: projects}, id, epoch), do: fun.(id, epoch, Map.get(projects, id))

  @impl true
  def handle_cast({:unregister, id}, state) do
    state = forget(state, id)
    {:noreply, %{state | registered: Map.delete(state.registered, id), projects: Map.delete(state.projects, id)}}
  end

  defp forget(state, id) do
    %{state | reads: Map.delete(state.reads, id), notified: MapSet.reject(state.notified, &match?({^id, _}, &1))}
  end

  # Expiry is enforced here from the registered lease alone, with no GitHub read, so a run whose
  # renewals fail (GitHub unreachable from this machine) stops even if its agent never hits a guard.
  @impl true
  def handle_info(:renew_leases, state) do
    now = state.clock.()

    state = Enum.reduce(state.registered, state, fn {id, record}, acc -> renew_or_stop(acc, id, record, now) end)

    schedule_renewal(state.renew_interval_ms)
    {:noreply, state}
  end

  defp renew_or_stop(state, id, record, now) do
    if Lease.expiring?(record, now) do
      notify_moved(state, id, record, {:moved, %{owner: record.gateway_label, epoch: record.epoch, state: "lease_expiring"}})
    else
      Task.start(fn -> state.renew_fun.(id) end)
      state
    end
  end

  defp observe(state, id, record, now) do
    case state.reads do
      %{^id => {at, observed}} when now - at <= @max_age_ms ->
        {observed, state}

      _ ->
        # One attempt: a retry's sleep here would time out `register/3` for other tickets (#8799).
        case state.read_fun.(record.repo, record.ticket, max_attempts: 1) do
          {:ok, %{record: current}} -> {{:ok, current}, %{state | reads: Map.put(state.reads, id, {now, {:ok, current}})}}
          {:ok, _no_record} -> {{:ok, nil}, %{state | reads: Map.put(state.reads, id, {now, {:ok, nil}})}}
          {:unknown, why} -> {{:error, why}, state}
        end
    end
  end

  defp verdict({:error, why}, _mine, _now), do: {:unknown, {:read_failed, why}}
  defp verdict({:ok, nil}, mine, _now), do: {:moved, %{owner: "-", epoch: mine.epoch, state: "absent"}}

  defp verdict({:ok, current}, mine, now) do
    ours? =
      current.state == "owned" and current.gateway_id == mine.gateway_id and current.daemon_key == mine.daemon_key and
        current.epoch == mine.epoch

    cond do
      # The ref's lease only ever grows while we own it, so a cached read errs towards stopping.
      ours? and Lease.expiring?(current, now) -> {:moved, %{owner: current.gateway_label, epoch: current.epoch, state: "lease_expiring"}}
      ours? -> {:ok, %{epoch: mine.epoch}}
      true -> {:moved, %{owner: if(current.state == "owned", do: current.gateway_label, else: "-"), epoch: current.epoch, state: current.state}}
    end
  end
end
