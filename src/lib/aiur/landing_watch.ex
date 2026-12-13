defmodule Aiur.LandingWatch do
  @moduledoc "Daemon-side owner for approved pull requests through the merge queue."
  use GenServer
  require Logger

  alias Aiur.Alerts
  alias Aiur.Events
  alias Aiur.GitHub.{Access, CiReadiness, CIRecovery, Client, Config, HumanReviewGate}

  alias Aiur.LandingWatch.{
    ApprovalGuard,
    ApprovedRecovery,
    CancelledCI,
    Classifier,
    ConflictRouting,
    ConflictUpdate,
    DisjointFailureCache,
    Journal,
    LandingReconciliation,
    LocalRead,
    MainRedRearm,
    MergeQueueHead,
    Observer,
    PolicyLanding,
    PrRerun,
    RecoveryRuntime,
    RunnerQueue,
    TicketRouting,
    UnapprovedRecovery
  }

  alias Aiur.PrMerge.Queue

  @default_interval_ms 60_000

  @spec start_link(keyword()) :: GenServer.on_start()
  def start_link(opts \\ []), do: GenServer.start_link(__MODULE__, opts, name: Keyword.get(opts, :name, __MODULE__))

  @spec state(GenServer.server()) :: map()
  def state(server \\ __MODULE__) do
    GenServer.call(server, :state)
  catch
    :exit, {:noproc, _} -> %{watcher: :not_running}
    :exit, _ -> %{watcher: :unavailable}
  end

  @impl true
  def init(opts) do
    interval = Keyword.get(opts, :interval_ms, @default_interval_ms)
    # CI-file merges let older failed PR runs rerun instead of routing to rework.
    if Keyword.get(opts, :subscribe, true), do: Enum.each(["system.pr.merged", "ticket.*.pr.merged", "system.main.ci.failed.resolved"], &Events.subscribe/1)
    send(self(), :poll)

    {:ok,
     %{
       watcher: :running,
       last_poll_at_ms: nil,
       last_error: nil,
       conflict_census: nil,
       interval_ms: interval,
       opts: opts,
       task: nil,
       pending_recovery_window: nil,
       active_recovery_window: nil,
       active_recovery_attempt: 0
     }}
  end

  @impl true
  def handle_call(:state, _from, state) do
    queue_head = with {:ok, journal} <- Journal.state(state.opts), do: MergeQueueHead.snapshot(journal)
    extra = %{merge_group_requeues_by_hour: Journal.merge_group_requeues_by_hour(state.opts), rerun_backlog: Journal.rerun_backlog(state.opts), queue_head: queue_head}
    {:reply, Map.merge(Map.take(state, [:watcher, :last_poll_at_ms, :last_error, :conflict_census]), extra), state}
  end

  @impl true
  def handle_info(:poll, %{task: task} = state) when not is_nil(task) do
    schedule_poll(state)
    {:noreply, state}
  end

  def handle_info(:poll, state) do
    schedule_poll(state)
    owner = self()
    task = Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn -> poll(Keyword.put(state.opts, :conflict_census_to, owner)) end)
    {:noreply, %{state | task: task, watcher: :running}}
  rescue
    error ->
      Logger.warning("landing watcher could not start poll: #{Exception.message(error)}")
      {:noreply, %{state | watcher: :unavailable, last_error: :poll_start_failed}}
  end

  def handle_info({:event, %{topic: "system.main.ci.failed.resolved", red_since: red_since, recovered_at: recovered_at}}, state)
      when is_integer(red_since) and is_integer(recovered_at) and red_since <= recovered_at do
    window = {red_since, recovered_at}
    _ = MainRedRearm.open_window(window, state.opts)

    case state.task do
      nil ->
        send(self(), {:poll_recovery, window, 0})
        {:noreply, state}

      _task ->
        {:noreply, %{state | pending_recovery_window: {window, 0}}}
    end
  end

  def handle_info({:poll_recovery, window, attempt}, state) do
    if state.task do
      {:noreply, %{state | pending_recovery_window: {window, attempt}}}
    else
      owner = self()

      task =
        Task.Supervisor.async_nolink(Aiur.TaskSupervisor, fn ->
          poll(Keyword.merge(state.opts, main_ci_recovery_window: window, conflict_census_to: owner))
        end)

      {:noreply, %{state | task: task, active_recovery_window: window, active_recovery_attempt: attempt}}
    end
  end

  def handle_info({:conflict_census, census}, state), do: {:noreply, %{state | conflict_census: census}}

  def handle_info({ref, result}, %{task: %{ref: ref}} = state) do
    Process.demonitor(ref, [:flush])
    now = System.system_time(:millisecond)

    case result do
      :ok ->
        next = %{state | task: nil, watcher: :running, last_poll_at_ms: now, last_error: nil, active_recovery_window: nil, active_recovery_attempt: 0}
        :telemetry.execute([:aiur, :landing_watch, :poll, :stop], %{}, %{result: :ok})
        if next.pending_recovery_window, do: send(self(), RecoveryRuntime.message(next.pending_recovery_window))
        {:noreply, %{next | pending_recovery_window: nil}}

      {:error, reason} ->
        Logger.warning("landing watcher poll unavailable: #{inspect(reason)}")
        next = %{state | task: nil, watcher: :unavailable, last_poll_at_ms: now, last_error: inspect(reason)}
        :telemetry.execute([:aiur, :landing_watch, :poll, :stop], %{}, %{result: :error})
        {:noreply, RecoveryRuntime.retry_or_drain(next)}
    end
  end

  def handle_info({:DOWN, ref, :process, _pid, reason}, %{task: %{ref: ref}} = state) do
    Logger.warning("landing watcher poll crashed: #{inspect(reason)}")
    next = %{state | task: nil, watcher: :unavailable, last_error: inspect(reason)}
    :telemetry.execute([:aiur, :landing_watch, :poll, :stop], %{}, %{result: :error})
    {:noreply, RecoveryRuntime.retry_or_drain(next)}
  end

  def handle_info({:event, %{topic: topic} = event}, state) when is_binary(topic) do
    Task.Supervisor.start_child(Aiur.TaskSupervisor, fn -> PrRerun.record_merge(event, state.opts) end)
    {:noreply, state}
  end

  def handle_info(_message, state), do: {:noreply, state}

  defp schedule_poll(state) do
    Keyword.get(state.opts, :send_after_fun, &Process.send_after/3).(self(), :poll, state.interval_ms)
  end

  @spec poll(keyword()) :: :ok | {:error, term()}
  def poll(opts \\ []), do: poll_once(opts)

  defp poll_once(opts) do
    if Aiur.LocalMergeQueue.enabled?(), do: :ok, else: poll_hosted(opts)
  end

  defp poll_hosted(opts) do
    case LocalRead.run(Keyword.get(opts, :observe_fun, &Observer.observe/1), [opts], opts) do
      {:ok, observations} when is_list(observations) -> poll_observations(observations, opts)
      {:error, _} = error -> error
      _ -> {:error, :invalid_observations}
    end
  end

  defp poll_observations(observations, opts) do
    if Enum.all?(observations, &is_map/1) do
      case Keyword.get(opts, :journal_prune_fun, &Journal.retain_current_heads/2).(observations, opts) do
        :ok ->
          record_conflicts(observations, opts)
          _ = report_runner_queue(observations, opts)
          process_and_reconcile(observations, opts)

        {:error, _} = error ->
          error

        _ ->
          {:error, :journal_prune_unconfirmed}
      end
    else
      {:error, :invalid_observations}
    end
  end

  defp record_conflicts(observations, opts) do
    if owner = opts[:conflict_census_to] do
      open = Enum.filter(observations, &(&1[:state] == "OPEN"))
      unknown_state = Enum.count(observations, &(&1[:state] not in ["OPEN", "CLOSED", "MERGED"]))
      unknown = unknown_state + Enum.count(open, &(&1[:mergeable] not in ["CONFLICTING", "MERGEABLE"]))

      census = %{
        repo: Config.repo(),
        open: length(open),
        conflicting: Enum.count(open, &(&1[:mergeable] == "CONFLICTING")),
        unknown: unknown,
        observed_at_ms: System.system_time(:millisecond)
      }

      send(owner, {:conflict_census, census})
    end
  end

  defp report_runner_queue(observations, opts) do
    case Keyword.get(opts, :runner_queue_fun, &RunnerQueue.report/2).(observations, opts) do
      :ok ->
        :ok

      {:error, reason} ->
        Logger.warning("landing watcher runner queue reconciliation unavailable: #{inspect(reason)}")

      _ ->
        Logger.warning("landing watcher runner queue reconciliation returned an invalid result")
    end
  end

  defp process_and_reconcile(observations, opts) do
    LandingReconciliation.process(observations, opts, &process_all/2)
  end

  defp process_all(observations, opts) do
    DisjointFailureCache.run(observations, opts, &process_observation/2)
  end

  defp process_observation(observation, opts) do
    case Keyword.get(opts, :process_fun, &process/2).(observation, opts) do
      :ok -> :ok
      {:error, _} = error -> error
    end
  end

  @spec process(map(), keyword()) :: :ok | {:error, term()}
  def process(%{number: number, head: head} = observation, opts) when is_integer(number) and is_binary(head) do
    with :continue <- ApprovalGuard.process(observation, opts),
         :ok <- Keyword.get(opts, :retry_arm_fun, &ConflictUpdate.retry_arm/2).(observation, opts),
         :continue <- ApprovedRecovery.process(observation, opts) do
      case PolicyLanding.process(observation, opts) do
        :legacy -> recover_legacy(observation, opts)
        result -> result
      end
    end
  end

  def process(_observation, _opts), do: :ok

  defp recover_legacy(observation, opts) do
    with :continue <- CancelledCI.process(observation, opts), do: process_legacy(observation, opts)
  end

  defp process_legacy(observation, opts) do
    if Classifier.approved_at_head?(Map.get(observation, :raw, %{})) do
      process_approved(observation, opts)
    else
      UnapprovedRecovery.process(observation, opts)
    end
  end

  defp process_approved(%{number: number, raw: raw, head: head} = observation, opts) do
    current_approval = Keyword.get(opts, :approved_fun, &HumanReviewGate.pull_request_approved_at_head?/2)
    required_checks = Keyword.get(opts, :required_checks_fun, &CiReadiness.fetch_required_checks/1)
    ci_status = Keyword.get(opts, :ci_status_fun, &Client.fetch_commit_ci_status/2)
    required_result = Keyword.get(opts, :required_checks_snapshot, :not_fetched)
    required_result = if required_result == :not_fetched, do: LocalRead.run(required_checks, [opts], opts), else: required_result

    conflict_queue_persistent? = ConflictRouting.persistent_queue_conflict?(observation, opts)
    observation = Map.put(observation, :conflict_queue_persistent?, conflict_queue_persistent?)
    observation = if conflict_queue_persistent?, do: Map.put(observation, :conflicting_queue_prs, ConflictRouting.queue_prs_ahead(observation, opts)), else: observation

    with true <- Classifier.approved_at_head?(raw),
         {:ok, true} <- LocalRead.run(current_approval, [number, opts], opts),
         # A conflict blocks landing whatever CI says, queued or not (#4729).
         false <- ConflictRouting.conflicting?(observation),
         {:ok, required} <- required_result,
         {:ok, %{check_runs: runs, commit_status: commit_status}} <- LocalRead.run(ci_status, [head, opts], opts) do
      result = Classifier.ci_verdict(runs, commit_status, %{"head" => %{"sha" => head}, "draft" => Map.get(raw, "isDraft")}, required_checks: {:ok, required})

      with :continue <- ApprovedRecovery.refresh(observation, result, opts),
           {:ok, runs} <- hydrate_failed_jobs(runs, opts) do
        handle_verdict(observation, result, runs, opts)
      end
    else
      {:ok, false} -> :ok
      false -> :ok
      true -> ConflictRouting.route(observation, &TicketRouting.rework/3, opts)
      {:error, reason} -> {:error, reason}
      _ -> {:error, :invalid_approved_pull_request_observation}
    end
  end

  @spec rework(map(), [map()], keyword()) :: :ok | {:error, term()}
  def rework(observation, failures, opts) do
    if Keyword.get(opts, :hold_rework, false),
      do: :ok,
      else: TicketRouting.rework(observation, failures, opts)
  end

  @spec hydrate_failed_jobs([map()], keyword()) :: {:ok, [map()]} | {:error, term()}
  def hydrate_failed_jobs(runs, opts) do
    runs
    |> Enum.reduce_while({:ok, []}, fn run, {:ok, acc} ->
      case hydrate_run(run, opts) do
        {:ok, hydrated} -> {:cont, {:ok, acc ++ [hydrated]}}
        {:error, reason} -> {:halt, {:error, reason}}
      end
    end)
  end

  defp hydrate_run(run, opts) do
    if run["status"] == "completed" and run["conclusion"] in ["failure", "timed_out", "startup_failure"] and is_integer(run["run_id"]) do
      case LocalRead.run(Keyword.get(opts, :jobs_fun, &CIRecovery.jobs/2), [run["run_id"], opts], opts) do
        {:ok, jobs} ->
          {:ok,
           run
           |> Map.put("workflow_jobs", jobs)
           |> Map.put("jobs", Enum.filter(jobs, &(&1["name"] == run["name"])))}

        {:error, reason} ->
          {:error, {:required_check_job_evidence_unavailable, run["name"], reason}}
      end
    else
      {:ok, run}
    end
  end

  defp handle_verdict(%{merge_queue_entry: entry}, %{decision: :pending, pending_reason: :ci_cancelled}, _runs, _opts) when is_map(entry),
    do: :ok

  defp handle_verdict(
         observation,
         %{decision: :pending, pending_reason: :ci_cancelled},
         runs,
         opts
       ),
       do: TicketRouting.handle_person_cancel(observation, runs, opts)

  defp handle_verdict(
         %{mergeable: "MERGEABLE", merge_state_status: "CLEAN"} = observation,
         %{decision: :pending},
         _runs,
         opts
       ),
       do: TicketRouting.eligibility(observation, opts)

  defp handle_verdict(_observation, %{decision: :pending}, _runs, _opts), do: :ok

  defp handle_verdict(observation, %{decision: :failed} = result, runs, opts) do
    case approved_landing?(observation) do
      :landing ->
        :ok

      :unknown ->
        TicketRouting.emit_landing_state_attention(observation, opts)

      :not_landing ->
        PrRerun.handle_failure(observation, result, runs, opts)

      # Auto-merge never enqueues a red head, so only a rerun or refresh lands it (#4930); rework stays held (#4684).
      :auto_merge ->
        handle_auto_merge_failure(observation, result, runs, opts)
    end
  end

  defp handle_verdict(observation, %{decision: :passed}, _runs, opts),
    do: TicketRouting.eligibility(observation, opts)

  defp handle_auto_merge_failure(observation, result, runs, opts) do
    case Keyword.get(opts, :main_ci_recovery_window) do
      {red_since, recovered_at} = window when is_integer(red_since) and is_integer(recovered_at) ->
        recovery_result = PrRerun.recover_main_ci(observation, runs, window, opts)
        if recovery_result in [:submitted, :deferred], do: :ok, else: recovery_result

      _ ->
        PrRerun.handle_failure(observation, result, runs, Keyword.put(opts, :hold_rework, true))
    end
  end

  # `process/2` only reaches here for a PR approved at its head, and this poll's
  # own GraphQL read carries the landing fields, so no extra request is needed.
  defp approved_landing?(%{merge_queue_entry: entry}) when is_map(entry), do: :landing
  defp approved_landing?(%{auto_merge_request: auto_merge, merge_queue_entry: nil}) when is_map(auto_merge), do: :auto_merge
  defp approved_landing?(%{auto_merge_request: nil, merge_queue_entry: nil}), do: :not_landing
  defp approved_landing?(_observation), do: :unknown

  @doc false
  @spec emit_once(map(), String.t(), String.t(), String.t(), String.t(), boolean(), keyword()) :: :ok | {:error, term()}
  def emit_once(observation, marker, topic, message, reason, needs_attention, opts) do
    case Journal.claim_alert(observation.number, observation.head, marker, opts) do
      {:ok, :new} ->
        emitter = Keyword.get(opts, :alert_emitter, &Alerts.emit_system/2)

        case emitter.(topic, central: true, durable: true, needs_attention: needs_attention, message: message, reason: reason) do
          :ok ->
            :ok

          {:error, _} = error ->
            _ = Journal.release_alert(observation.number, observation.head, marker, opts)
            error

          _ ->
            _ = Journal.release_alert(observation.number, observation.head, marker, opts)
            {:error, :alert_publication_unconfirmed}
        end

      {:ok, :already_claimed} ->
        :ok

      {:error, _} = error ->
        error
    end
  end

  @doc false
  @spec enqueue_pull_request(map()) :: {:ok, term()} | {:error, term()}
  def enqueue_pull_request(observation) do
    api = fn "post", "graphql", %{query: query, variables: variables} ->
      with {:ok, token} <- Access.require_token([]),
           do: Access.github_graphql(&Access.default_request_fun/1, token, query, variables, caller: "landing_watch_enqueue")
    end

    Queue.enqueue(api, %{node_id: observation.node_id, head: observation.head})
  end
end
