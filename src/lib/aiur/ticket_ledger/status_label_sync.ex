defmodule Aiur.TicketLedger.StatusLabelSync do
  @moduledoc """
  Gives every open issue its Beads `status:*` label (#8626).

  Runs only when `tracker.github.status_labels` is on. It owns every
  `status:*` write, so no GitHub call lands on the orchestrator's transition
  path:

    * `Aiur.GitHub.StatusLabels.request_sync/1` (sent by `Aiur.GitHub.Tracker`
      after a relevant lifecycle write) queues one issue. Requests for a queued issue coalesce.
    * Each available open-ticket update re-reads the listing and replaces the
      backfill queue with the tickets whose listed labels disagree with their
      derived status. The update itself carries only the generation and status. This
      covers issues from before the label existed and issues relabelled
      outside Aiur.

  The queue drains one issue at a time: requested issues first, about a second
  apart, then backfill issues ten seconds apart. Each sync re-reads the issue,
  so a stale listing or request costs a read rather than a wrong write.
  """

  use GenServer

  require Logger

  alias Aiur.GitHub.Config, as: GitHubConfig
  alias Aiur.GitHub.StatusLabels
  alias Aiur.OpenTicketSource.Snapshot
  alias Aiur.Orchestrator.TicketTransition
  alias Aiur.TestRunState

  @interval_ms 10_000
  @request_interval_ms 1_000

  @doc "The child spec, or `nil` while `tracker.github.status_labels` is off so no sync runs."
  @spec primary_child((-> :ok | {:error, term()}), (-> Snapshot.t())) :: Supervisor.child_spec() | nil
  def primary_child(subscribe, snapshot) do
    if GitHubConfig.status_labels?(),
      do: Supervisor.child_spec({__MODULE__, subscribe: subscribe, snapshot: snapshot}, id: __MODULE__, restart: :temporary)
  end

  @doc false
  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts) do
    case Keyword.get(opts, :name, StatusLabels.server()) do
      nil -> GenServer.start_link(__MODULE__, opts)
      name -> GenServer.start_link(__MODULE__, opts, name: name)
    end
  end

  @impl true
  def init(opts) do
    subscribe = Keyword.fetch!(opts, :subscribe)
    snapshot = Keyword.fetch!(opts, :snapshot)

    cond do
      Keyword.get(opts, :check_runtime?, true) and not runtime_enabled?() ->
        :ignore

      subscribe.() != :ok ->
        :ignore

      true ->
        state = %{
          snapshot: snapshot,
          prefix: Keyword.get_lazy(opts, :prefix, &GitHubConfig.label_prefix/0),
          sync: Keyword.get(opts, :sync, &sync/2),
          enabled?: Keyword.get(opts, :enabled?, &GitHubConfig.status_labels?/0),
          interval_ms: Keyword.get(opts, :interval_ms, @interval_ms),
          request_interval_ms: Keyword.get(opts, :request_interval_ms, @request_interval_ms),
          requested: [],
          backfill: [],
          timer: nil
        }

        {:ok, enqueue_snapshot(state, snapshot.())}
    end
  end

  @impl true
  def handle_cast({:request, issue_id}, state) do
    state =
      if issue_id in state.requested,
        do: state,
        else: %{state | requested: state.requested ++ [issue_id], backfill: List.delete(state.backfill, issue_id)}

    {:noreply, schedule(state, 0)}
  end

  @impl true
  def handle_info({:open_tickets_updated, %{status: :available}}, state),
    do: {:noreply, enqueue_snapshot(state, state.snapshot.())}

  def handle_info({:open_tickets_updated, _update}, state), do: {:noreply, state}

  def handle_info(:drain, state) do
    state = %{state | timer: nil}

    case next(state) do
      nil ->
        {:noreply, state}

      {kind, issue_id, state} ->
        if state.enabled?.(), do: safe_sync(state, issue_id)
        {:noreply, schedule(state, if(kind == :requested, do: state.request_interval_ms, else: state.interval_ms))}
    end
  end

  @impl true
  def terminate(reason, _state) when reason in [:normal, :shutdown], do: :ok
  def terminate({:shutdown, _}, _state), do: :ok

  def terminate(reason, _state) do
    Logger.error("Status label sync stopped; status:* labels stay unsynced until the daemon restarts: #{inspect(reason)}")
  end

  @doc "The open tickets whose listed status label disagrees with their workflow labels."
  @spec mismatched(Snapshot.t() | map(), String.t()) :: [String.t()]
  def mismatched(%{status: :available, tickets: tickets}, prefix) do
    for ticket <- tickets, StatusLabels.plan("open", ticket.labels, prefix) != {[], []}, do: ticket.identifier
  end

  def mismatched(_snapshot, _prefix), do: []

  defp enqueue_snapshot(state, snapshot) do
    case snapshot do
      %{status: :available} ->
        backfill = Enum.reject(mismatched(snapshot, state.prefix), &(&1 in state.requested))
        schedule(%{state | backfill: backfill}, 0)

      _ ->
        state
    end
  end

  defp next(%{requested: [issue_id | rest]} = state), do: {:requested, issue_id, %{state | requested: rest}}
  defp next(%{backfill: [issue_id | rest]} = state), do: {:backfill, issue_id, %{state | backfill: rest}}
  defp next(_state), do: nil

  # One timer at a time: a request never shortens the pause after a sync.
  defp schedule(%{timer: nil, requested: [], backfill: []} = state, _delay), do: state
  defp schedule(%{timer: nil} = state, delay), do: %{state | timer: Process.send_after(self(), :drain, delay)}
  defp schedule(state, _delay), do: state

  defp safe_sync(state, issue_id) do
    state.sync.(issue_id, state.prefix)
  rescue
    error -> Logger.warning("Status label sync raised issue=#{issue_id}: #{Exception.message(error)}")
  catch
    kind, reason -> Logger.warning("Status label sync failed issue=#{issue_id}: #{inspect({kind, reason})}")
  end

  defp runtime_enabled? do
    Application.get_env(:aiur, :open_ticket_poll?, true) and not TestRunState.active?() and GitHubConfig.status_labels?()
  end

  defp sync(identifier, prefix) do
    TicketTransition.with_writer(:status_label_sync, fn -> StatusLabels.sync(identifier, prefix) end)
  end
end
