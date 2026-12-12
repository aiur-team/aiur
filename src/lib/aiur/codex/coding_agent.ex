defmodule Aiur.Codex.CodingAgent do
  @moduledoc "Minimal client for the Codex app-server JSON-RPC 2.0 stream over stdio."

  @behaviour Aiur.CodingAgent.Backend
  @behaviour Aiur.AppServer.Adapter

  alias Aiur.AppServer.{Adapter, InterruptHandshake, Messages, ProviderTurnLedger, Rpc, Transport}
  alias Aiur.AppServer.Rpc.StreamDiagnostics

  alias Aiur.Codex.{
    AccountGeneration,
    AppServerPort,
    Compaction,
    EventNormalizer,
    Handshake,
    Interrupts,
    LivenessProbe,
    OperatorDelivery,
    SessionLifecycle,
    StartupFailure,
    TurnEvents,
    TurnLoop,
    TurnOverrides
  }

  alias Aiur.Config
  alias Aiur.Harness.NativeFork

  @doc false
  @spec restore_handoff_session(map(), Aiur.Issue.t(), GenServer.server()) :: map()
  def restore_handoff_session(session, issue, server) do
    binding = AccountGeneration.new_binding(server)

    session =
      Map.merge(session, %{
        account_generation_binding: binding.binding,
        account_generation_authority: binding.authority,
        account_generation_context: binding.context,
        account_generation_topic: binding.topic
      })

    metadata = Map.get(session, :metadata, %{})

    session
    |> Map.put(:containment, SessionLifecycle.register_pause_containment(issue.identifier, metadata, session.workspace))
    |> Map.put(:account_generation_notification_handler, SessionLifecycle.notification_handler(session, fn _ -> :ok end))
  end

  @doc false
  @spec compact_session(map(), String.t(), keyword()) :: {:ok, map()} | {:error, term()}
  def compact_session(%{port: port}, thread_id, opts), do: Compaction.request_compact(port, thread_id, opts)

  @type session :: %{
          port: port() | pid(),
          metadata: map(),
          approval_policy: String.t() | map(),
          auto_approve_requests: boolean(),
          thread_sandbox: String.t(),
          turn_sandbox_policy: map(),
          thread_id: String.t(),
          resumed: boolean(),
          workspace: Path.t(),
          account_generation_binding: reference(),
          account_generation_topic: String.t(),
          provider_turn_store: pid(),
          clock: (-> DateTime.t()),
          reset_time_zone: Aiur.Codex.ResetTime.zone(),
          reset_min_delay_seconds: pos_integer()
        }
  @dialyzer {:nowarn_function, run: 4}
  @spec run(Path.t(), String.t(), map(), keyword()) :: {:ok, map()} | {:error, term()}
  def run(workspace, prompt, issue, opts \\ []) do
    case start_session(workspace, opts) do
      {:ok, session} ->
        try do
          run_turn(session, prompt, issue, opts)
        after
          stop_session(session)
        end

      {:error, reason} ->
        {:error, reason}
    end
  end

  @impl Aiur.CodingAgent.Backend
  def start_session(workspace, opts \\ []) do
    worker_host = Keyword.get(opts, :worker_host)
    model = Keyword.get(opts, :model)
    effort = Keyword.get(opts, :effort)
    resume_thread_id = Keyword.get(opts, :resume_thread_id)
    on_process_group_started = Keyword.get(opts, :on_process_group_started, fn _process_group_id -> :ok end)
    on_provider_started = Keyword.get(opts, :on_provider_started, fn _provider -> :ok end)
    identifier = Keyword.get(opts, :identifier)
    on_message = Keyword.get(opts, :on_message, &Messages.default_on_message/1)
    account_generation_server = Keyword.get(opts, :account_generation_server, Aiur.ProviderAccountGeneration)

    with {:ok, expanded_workspace} <- AppServerPort.validate_workspace_cwd(workspace, worker_host),
         {:ok, port} <-
           AppServerPort.start_port(
             expanded_workspace,
             worker_host,
             model,
             effort,
             on_process_group_started,
             on_provider_started,
             Keyword.get(opts, :env, [])
           ) do
      metadata = AppServerPort.port_metadata(port, worker_host)
      containment = SessionLifecycle.register_pause_containment(identifier, metadata, expanded_workspace)

      account_generation = AccountGeneration.new_binding(account_generation_server)

      lifecycle_session = %{
        port: port,
        metadata: metadata,
        account_generation_binding: account_generation.binding,
        account_generation_authority: account_generation.authority,
        account_generation_context: account_generation.context,
        account_generation_topic: account_generation.topic,
        account_generation_server: account_generation_server,
        instance_mode: Keyword.get_lazy(opts, :instance_mode, &Config.booted_instance_mode/0),
        account_name: Keyword.get(opts, :account_name),
        account_selection_reason: Keyword.get(opts, :account_selection_reason)
      }

      notification_handler = SessionLifecycle.notification_handler(lifecycle_session, on_message)
      settings_ref = make_ref()
      handshake_opts = [on_notification: notification_handler, on_thread_settings: fn settings -> send(self(), {settings_ref, settings}) end]

      # Local spawns wrap Codex in bash; remote spawns expose ssh as the local pid.
      reaper_comm = if is_binary(worker_host), do: "ssh", else: "codex"

      Aiur.ProcessReaper.register(:agent, {:os_pid, metadata[:codex_app_server_pid]},
        comm: reaper_comm,
        ticket: identifier,
        backend: "codex",
        worker_host: worker_host,
        remote: is_binary(worker_host)
      )

      with {:ok, session_policies} <- session_policies(expanded_workspace, worker_host),
           {:ok, thread_id, resumed?, supports_account_reads?, reported_service_tier} <-
             Handshake.establish_with_rate_limits(
               port,
               expanded_workspace,
               Map.merge(session_policies, %{model: model, effort: effort}),
               resume_thread_id,
               handshake_opts
             ),
           :ok <- SessionLifecycle.observe_startup(port, supports_account_reads?, lifecycle_session, handshake_opts),
           {:ok, provider_turn_store} <- ProviderTurnLedger.start_store() do
        reported =
          receive do
            {^settings_ref, settings} -> settings
          after
            0 -> %{}
          end

        model = reported["model"] || model
        effort = reported["reasoningEffort"] || effort

        {:ok,
         lifecycle_session
         |> Map.merge(%{
           port: port,
           metadata: metadata,
           approval_policy: session_policies.approval_policy,
           auto_approve_requests: session_policies.approval_policy == "never",
           thread_sandbox: session_policies.thread_sandbox,
           turn_sandbox_policy: session_policies.turn_sandbox_policy,
           thread_id: thread_id,
           resumed: resumed?,
           fork_config_dir: NativeFork.config_dir(:codex, Keyword.get(opts, :env, [])),
           workspace: expanded_workspace,
           containment: containment,
           worker_host: worker_host,
           model: model,
           effort: effort,
           routed_launch_effort: Keyword.get(opts, :effort),
           # The tier the thread runs on: the app-server's report wins, because
           # a resumed thread keeps the tier it was started with.
           service_tier: reported_service_tier || Map.get(session_policies, :service_tier),
           account_generation_notification_handler: notification_handler,
           provider_turn_store: provider_turn_store,
           clock: Keyword.get(opts, :clock, &DateTime.utc_now/0),
           reset_time_zone: Keyword.get_lazy(opts, :reset_time_zone, &Config.codex_reset_time_zone/0),
           reset_min_delay_seconds: Keyword.get_lazy(opts, :reset_min_delay_seconds, &Config.codex_reset_min_delay_seconds/0)
         })}
      else
        {:error, reason} ->
          handle_startup_failure(port, reason, identifier, opts, lifecycle_session, containment)
      end
    end
  end

  defp handle_startup_failure(port, reason, identifier, opts, lifecycle_session, containment) do
    reason = recover_startup_exit(port, reason)
    record_startup_exit(port, reason, identifier, opts)
    StreamDiagnostics.clear(port)
    AccountGeneration.process_stopped(lifecycle_session)
    SessionLifecycle.cleanup_port(port, containment)
    {:error, reason}
  end

  defp record_startup_exit(port, {:port_exit, status}, identifier, opts) do
    StartupFailure.record(identifier, Keyword.get(opts, :attempt_id), status, StreamDiagnostics.recent_text(port))
  end

  defp record_startup_exit(_port, _reason, _identifier, _opts), do: :ok

  defp recover_startup_exit(port, :port_closed) do
    collect_startup_exit(port, System.monotonic_time(:millisecond) + 100, "")
  end

  defp recover_startup_exit(port, {:response_error, _} = reason) when is_pid(port) do
    case collect_startup_exit(port, System.monotonic_time(:millisecond) + 100, "") do
      :port_closed -> reason
      exit -> exit
    end
  end

  defp recover_startup_exit(_port, reason), do: reason

  defp collect_startup_exit(port, deadline, pending) do
    receive do
      {^port, {:data, {:eol, chunk}}} ->
        StreamDiagnostics.record(port, pending <> to_string(chunk))
        :ok = Transport.acknowledge(port)
        collect_startup_exit(port, deadline, "")

      {^port, {:data, {:noeol, chunk}}} ->
        next = String.slice(pending <> to_string(chunk), -1_000, 1_000)
        collect_startup_exit(port, deadline, next)

      {^port, {:exit_status, status}} ->
        if pending != "", do: StreamDiagnostics.record(port, pending)
        {:port_exit, status}
    after
      max(0, deadline - System.monotonic_time(:millisecond)) -> :port_closed
    end
  end

  @impl Aiur.CodingAgent.Backend
  def run_turn(
        %{
          auto_approve_requests: auto_approve_requests,
          thread_id: thread_id,
          workspace: workspace
        } = session,
        prompt,
        issue,
        opts \\ []
      )
      when is_boolean(auto_approve_requests) and is_binary(thread_id) and is_binary(workspace) do
    on_message = Keyword.get(opts, :on_message, &Messages.default_on_message/1)
    session = Map.put(session, :account_generation_notification_handler, SessionLifecycle.notification_handler(session, on_message))
    Adapter.run_turn(__MODULE__, session, prompt, issue, opts)
  end

  @impl Aiur.CodingAgent.Backend
  def stop_session(%{port: port} = session) when is_port(port) or is_pid(port) do
    AccountGeneration.process_stopped(session)
  after
    try do
      SessionLifecycle.cleanup_port(port, Map.get(session, :containment))
    after
      ProviderTurnLedger.stop_store(Map.get(session, :provider_turn_store))
    end
  end

  @impl Aiur.CodingAgent.Backend
  def send_operator_message(session, payload), do: OperatorDelivery.send_operator_message(session, payload)
  @impl Aiur.CodingAgent.Backend
  def steer(session, payload, expected_turn_id), do: OperatorDelivery.steer(session, payload, expected_turn_id)
  @impl Aiur.CodingAgent.Backend
  def normalize_event(event), do: EventNormalizer.normalize_event(event)

  @impl Aiur.CodingAgent.Backend
  def fork_capability, do: :native

  @impl Aiur.CodingAgent.Backend
  def fork_session(session, request), do: NativeFork.run(:codex, session, request)

  defp session_policies(workspace, nil), do: Config.codex_runtime_settings(workspace)
  defp session_policies(workspace, worker_host) when is_binary(worker_host), do: Config.codex_runtime_settings(workspace, remote: true)

  @impl Aiur.AppServer.Adapter
  @doc false
  def start_turn(session, prompt, issue), do: Handshake.start_turn(session, prompt, issue)
  @impl Aiur.AppServer.Adapter
  @doc false
  def turn_effort(session, issue), do: TurnOverrides.effort(session, issue)
  @impl Aiur.AppServer.Adapter
  @doc false
  def backend_label, do: "Codex"
  @impl Aiur.AppServer.Adapter
  @doc false
  def loop_state_extras(session) do
    Map.get(session, :provider_turn_store)
    |> ProviderTurnLedger.start_turn()
    |> Map.merge(InterruptHandshake.initial_state())
    |> Map.merge(%{auto_approve_requests: session.auto_approve_requests, turn_started?: false})
    |> LivenessProbe.schedule(session)
  end

  @impl Aiur.AppServer.Adapter
  @doc false
  def handle_interrupt_error(state, error), do: Interrupts.handle_interrupt_error(state, error)
  @impl Aiur.AppServer.Adapter
  @doc false
  def handle_method(session, state, payload, payload_string, method),
    do: TurnLoop.handle_method(session, state, payload, payload_string, method)

  @impl Aiur.AppServer.Adapter
  @doc false
  def handle_malformed(state, payload_string, port), do: TurnLoop.handle_malformed(state, payload_string, port)
  @impl Aiur.AppServer.Adapter
  @doc false
  def metadata_from_message(port, payload), do: TurnEvents.metadata_from_message(port, payload)
  @impl Aiur.AppServer.Adapter
  @doc false
  def send_frame(port, frame) do
    Rpc.send_line(port, frame)
    :ok
  rescue
    ArgumentError -> {:error, :port_closed}
  end
end
