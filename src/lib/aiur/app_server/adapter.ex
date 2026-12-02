defmodule Aiur.AppServer.Adapter do
  @moduledoc """
  Behaviour and shared run skeleton for app-server coding-agent backends.
  """

  require Logger

  alias Aiur.{AgentEnvironment, Config}
  alias Aiur.AgentEnvironment.ProviderAuth
  alias Aiur.AgentSandbox.ResourceLimits
  alias Aiur.AgentTools.Dispatch
  alias Aiur.AgentTools.ReviewThreadScope
  alias Aiur.AppServer.{Messages, RelayPort, Transport, TurnLoop, TurnState}
  alias Aiur.AppServer.Rpc.StreamDiagnostics
  alias Aiur.ProcessTree

  @port_line_bytes 1_048_576

  @callback backend_label() :: String.t()
  @callback send_frame(port() | pid(), map()) :: :ok | {:error, :port_closed}
  @callback metadata_from_message(port() | pid(), term()) :: map()
  @callback start_turn(session :: map(), prompt :: String.t(), issue :: map()) ::
              {:ok, String.t()} | {:error, term()}
  @callback loop_state_extras(session :: map()) :: map()
  @callback handle_interrupt_error(state :: map(), error :: term()) ::
              {:ok, :turn_completed} | {:paused, map()} | {:continue, map()} | {:error, term()}
  @callback handle_method(
              session :: map(),
              state :: map(),
              payload :: map(),
              payload_string :: String.t(),
              method :: String.t()
            ) :: term()
  @callback handle_malformed(state :: map(), payload_string :: String.t(), port() | pid()) ::
              {:continue, map()}

  @doc """
  Classifies the provider's retained non-JSON stream output for a turn that is
  about to fail, so a provider-side refusal is not settled as an agent defect.

  Returning `{:paused, payload}` routes the turn through the ordinary pause
  path — the same one an in-stream `usage_limit_exhausted` notification takes —
  which alerts the Executor, marks the route limited, and lets
  `Aiur.Orchestrator.RateLimitFallback` reroute to the fallback backend.
  Optional: a backend that declines simply keeps the original failure.
  """
  @callback classify_stream_failure(diagnostics :: String.t()) :: {:paused, map()} | :unclassified

  @doc "The reasoning effort a turn for `issue` runs at, when the backend can change it per turn."
  @callback turn_effort(session :: map(), issue :: map()) :: String.t() | nil

  @optional_callbacks classify_stream_failure: 1, turn_effort: 2

  @spec run_turn(module(), map(), String.t(), map(), keyword()) ::
          {:ok, map()} | {:paused, map()} | {:error, term()}
  def run_turn(backend, %{port: _port} = session, prompt, issue, opts) do
    on_message = Keyword.get(opts, :on_message, &Messages.default_on_message/1)
    on_safe_checkpoint = Keyword.get(opts, :on_safe_checkpoint, fn _checkpoint -> :noop end)
    on_provider_delivery = Keyword.get(opts, :on_provider_delivery, fn _metadata -> :ok end)

    callbacks = %{
      on_message: on_message,
      on_steer_claim: Keyword.get(opts, :on_steer_claim, fn -> :noop end),
      on_provider_delivery: on_provider_delivery,
      on_safe_checkpoint: on_safe_checkpoint,
      on_native_reply: Keyword.get(opts, :on_native_reply, fn _refs -> :none end)
    }

    tool_executor =
      Keyword.get(opts, :tool_executor, fn tool, arguments ->
        tool_opts =
          if tool in ["aiur_reply_review_thread", "aiur_resolve_review_thread"] do
            fetcher = Keyword.get(opts, :review_thread_pr_fetcher, &Aiur.CodeHost.fetch_open_pull_request_for_branch/1)
            [expected_pr_number: ReviewThreadScope.pull_request_number(issue, fetcher)]
          else
            []
          end

        Dispatch.execute(tool, arguments, tool_opts)
      end)

    case pause_latched?(session) do
      true ->
        {:paused, %{request_id: :containment, turn_id: nil, details: :pause_latched_before_turn}}

      false ->
        run_started_turn(backend, session, prompt, issue, callbacks, tool_executor)
    end
  end

  defp run_started_turn(backend, session, prompt, issue, callbacks, tool_executor) do
    metadata = session.metadata
    thread_id = session.thread_id

    # Retained stream output is scoped to one turn. Anything the provider
    # printed before this turn started describes a failure that already
    # settled, and letting it survive would let a stale banner mislabel an
    # unrelated later failure as a quota pause.
    StreamDiagnostics.clear(session.port)
    # Each turn starts and ends without load an earlier tool command left behind.
    Transport.reap_orphans(session.port)

    case backend.start_turn(session, prompt, issue) do
      {:ok, turn_id} ->
        TurnState.safe_invoke_success_callback(callbacks.on_provider_delivery, %{
          transport: :app_server,
          turn_id: turn_id
        })

        session_id = "#{thread_id}-#{turn_id}"
        effort = turn_effort(backend, session, issue)
        Logger.info("#{backend.backend_label()} session started for #{Messages.issue_context(issue)} session_id=#{session_id} effort=#{inspect(effort)}")

        Messages.emit_message(
          callbacks.on_message,
          :session_started,
          %{
            session_id: session_id,
            thread_id: thread_id,
            turn_id: turn_id,
            effort: effort
          },
          metadata
        )

        state =
          Map.merge(
            %{
              backend: backend,
              on_message: callbacks.on_message,
              on_safe_checkpoint: callbacks.on_safe_checkpoint,
              on_native_reply: callbacks.on_native_reply,
              on_steer_claim: callbacks.on_steer_claim,
              tool_executor: tool_executor,
              timeout_ms: Config.agent_turn_timeout_ms(),
              pending_line: "",
              outstanding_turns: 1,
              pending_operator_requests: %{},
              held_native_questions: %{},
              issue: issue,
              current_turn_id: turn_id,
              issue_identifier: Messages.issue_identifier(issue),
              pause_request_id: nil,
              pending_interrupt_request_id: nil,
              interrupt_action: nil
            },
            backend.loop_state_extras(session)
          )
          |> TurnState.initialize_turn_tracking()

        loop_result = TurnLoop.receive_loop(session, state)
        cancel_turn_liveness_probe(loop_result)
        Transport.reap_orphans(session.port)

        handle_turn_result(
          backend,
          issue,
          session_id,
          thread_id,
          turn_id,
          metadata,
          callbacks.on_message,
          loop_result
        )

      {:error, reason} ->
        Logger.warning("#{backend.backend_label()} turn start failed for #{Messages.issue_context(issue)}: #{inspect(reason)}")
        Messages.emit_message(callbacks.on_message, :startup_failed, %{reason: reason}, metadata)

        # A provider that refuses at turn start because the account is out of
        # quota reports the refusal on its stream, not in the RPC error.
        case classify_stream_failure(backend, StreamDiagnostics.recent_text(session.port)) do
          {:paused, payload} -> {:paused, payload}
          :unclassified -> {:error, {:turn_start_failed, reason}}
        end
    end
  end

  defp cancel_turn_liveness_probe({:continue, state}), do: cancel_probe_timer(state)
  defp cancel_turn_liveness_probe({:ok, state}), do: cancel_probe_timer(state)
  defp cancel_turn_liveness_probe({:error, {:response_timeout, :codex_liveness_probe, state}}), do: cancel_probe_timer(state)
  defp cancel_turn_liveness_probe({:error, {:liveness_probe_failed, _reason, state}}), do: cancel_probe_timer(state)
  defp cancel_turn_liveness_probe(_result), do: :ok

  defp cancel_probe_timer(state) when is_map(state) do
    case Map.get(state, :liveness_probe_timer) do
      timer when is_reference(timer) -> Process.cancel_timer(timer)
      _ -> :ok
    end
  end

  defp cancel_probe_timer(_state), do: :ok

  defp pause_latched?(session), do: Aiur.PauseContainment.paused?(Map.get(session, :containment))

  @doc """
  Asks `backend` to classify retained non-JSON stream output, or `:unclassified`
  when the backend does not implement `c:classify_stream_failure/1`.
  """
  @spec classify_stream_failure(module(), String.t()) :: {:paused, map()} | :unclassified
  def classify_stream_failure(backend, diagnostics) when is_atom(backend) and is_binary(diagnostics) do
    if diagnostics != "" and Code.ensure_loaded?(backend) and function_exported?(backend, :classify_stream_failure, 1) do
      backend.classify_stream_failure(diagnostics)
    else
      :unclassified
    end
  end

  def classify_stream_failure(_backend, _diagnostics), do: :unclassified

  defp turn_effort(backend, session, issue) do
    if Code.ensure_loaded?(backend) and function_exported?(backend, :turn_effort, 2),
      do: backend.turn_effort(session, issue),
      else: Map.get(session, :effort)
  end

  @spec start_port(Path.t(), String.t()) :: {:ok, port() | pid()} | {:error, term()}
  def start_port(workspace, command), do: start_port(workspace, command, fn _port -> :ok end, [])

  @doc false
  @spec start_port(Path.t(), String.t(), (port() | pid() -> term()), keyword()) :: {:ok, port() | pid()} | {:error, term()}
  def start_port(workspace, command, on_port_started, opts \\ []) when is_function(on_port_started, 1) and is_list(opts) do
    case ProviderAuth.stage(workspace, Keyword.get(opts, :env, [])) do
      {:ok, provider_env, auth_file} ->
        opts = opts |> Keyword.put(:env, provider_env) |> Keyword.put(:provider_auth_file, auth_file)
        result = start_staged_port(workspace, command, on_port_started, opts, provider_env)
        if match?({:error, _}, result), do: ProviderAuth.cleanup(auth_file)
        result

      {:error, reason} ->
        {:error, reason}
    end
  end

  defp start_staged_port(workspace, command, on_port_started, opts, provider_env) do
    if Config.settings!().agent.relay and Keyword.get(opts, :relay, true) do
      env = AgentEnvironment.workspace_env(workspace) ++ port_env(provider_env)

      case RelayPort.start(workspace, command, env, opts) do
        {:ok, relay} ->
          contain_port(relay, on_port_started)

        {:error, reason} ->
          Logger.warning("Relay unavailable, starting direct app-server: #{inspect(reason)}")
          start_direct_port(workspace, command, on_port_started, opts)
      end
    else
      start_direct_port(workspace, command, on_port_started, opts)
    end
  end

  defp start_direct_port(workspace, command, on_port_started, opts) do
    executable = System.find_executable("bash")

    if is_nil(executable) do
      {:error, :bash_not_found}
    else
      # The BEAM's port spawn already places each program in its own session and
      # process group (os_pid == pgid). That makes the app-server and its tool
      # descendants targetable as one recorded group after their immediate parent
      # exits, without ever selecting by workspace cwd. An explicit `setsid`
      # wrapper here would fork and leave os_pid a dead stub, orphaning the real
      # leader from both containment and the pgrep-anchored teardown walk.
      command_argv = [
        executable,
        "-c",
        AgentEnvironment.scrub_shell_command(
          ProviderAuth.shell_command(Keyword.get(opts, :provider_auth_file), command),
          trusted_bash_env: true
        )
      ]

      limit_wrap = Keyword.get(opts, :resource_limit_wrapper, Application.get_env(:aiur, :agent_sandbox_resource_limit_wrapper, &ResourceLimits.wrap/2))

      with {:ok, port_argv} <- limit_wrap.(command_argv, Keyword.get(opts, :resource_limits, [])) do
        [port_executable | port_args] = port_argv

        port =
          Port.open(
            {:spawn_executable, String.to_charlist(port_executable)},
            [
              :binary,
              :exit_status,
              :stderr_to_stdout,
              # workspace_env/1 has already removed the operator's BASH_ENV or
              # replaced it with Aiur's immutable build-admission hook.
              args: Enum.map(port_args, &String.to_charlist/1),
              cd: String.to_charlist(workspace),
              env: AgentEnvironment.workspace_env(workspace) ++ port_env(Keyword.get(opts, :env, [])),
              line: @port_line_bytes
            ]
          )

        # A write to a provider that already closed its stdin ends the port with
        # reason `:epipe`. Through the link that kills this runner before it can
        # restore a claimed queue item, so observe the port by monitor instead.
        Process.unlink(port)
        Port.monitor(port)

        # Invoke this while the spawn primitive still owns control. Callers use
        # it to record the local process-group lease before any handshake or
        # session setup can expose a live descendant to an abrupt runner death.
        contain_port(port, on_port_started)
      end
    end
  end

  defp contain_port(port, on_port_started) do
    case on_port_started.(port) do
      :ok ->
        {:ok, port}

      {:error, _reason} = error ->
        terminate_uncontained_port(port)
        error

      _other ->
        terminate_uncontained_port(port)
        {:error, :workspace_ownership_lost}
    end
  end

  # Launch adapters describe ephemeral environment values as strings because
  # tmux and System.cmd use strings. `Port.open/2` is stricter: it accepts
  # charlists only. Normalize at this one boundary so a capability-bearing
  # launch never fails (or renders its options in an argument error) before
  # the owned process starts.
  defp port_env(env) when is_list(env) do
    Enum.flat_map(env, fn
      {name, _value} = entry ->
        if AgentEnvironment.shell_startup_env_name?(name), do: [], else: normalize_port_env(entry)

      _other ->
        []
    end)
  end

  defp port_env(_env), do: []

  defp normalize_port_env({name, value}) when is_binary(name) and is_binary(value),
    do: [{String.to_charlist(name), String.to_charlist(value)}]

  defp normalize_port_env({name, false}) when is_binary(name),
    do: [{String.to_charlist(name), false}]

  defp normalize_port_env({name, value}) when is_list(name) and is_list(value), do: [{name, value}]
  defp normalize_port_env({name, false}) when is_list(name), do: [{name, false}]
  defp normalize_port_env(_other), do: []

  defp terminate_uncontained_port(port) do
    case Transport.os_pid(port) do
      {:os_pid, os_pid} -> ProcessTree.graceful_kill_tree(os_pid)
      _ -> :ok
    end

    try do
      Transport.close(port)
    rescue
      ArgumentError -> :ok
    end
  end

  @doc false
  @spec port_line_bytes() :: pos_integer()
  def port_line_bytes, do: @port_line_bytes

  defp handle_turn_result(backend, issue, session_id, thread_id, turn_id, _metadata, _on_message, {:ok, result}) do
    Logger.info("#{backend.backend_label()} session completed for #{Messages.issue_context(issue)} session_id=#{session_id}")

    {:ok,
     %{
       result: result,
       session_id: session_id,
       thread_id: thread_id,
       turn_id: turn_id
     }}
  end

  defp handle_turn_result(backend, issue, session_id, _thread_id, _turn_id, _metadata, _on_message, {:paused, payload}) do
    Logger.info("#{backend.backend_label()} session paused for #{Messages.issue_context(issue)} session_id=#{session_id}")
    {:paused, Map.put(payload, :session_id, session_id)}
  end

  defp handle_turn_result(backend, issue, session_id, _thread_id, _turn_id, metadata, on_message, {:error, reason}) do
    Logger.warning("#{backend.backend_label()} session ended with error for #{Messages.issue_context(issue)} session_id=#{session_id}: #{inspect(reason)}")

    Messages.emit_message(
      on_message,
      :turn_ended_with_error,
      %{
        session_id: session_id,
        reason: reason
      },
      metadata
    )

    {:error, reason}
  end
end
