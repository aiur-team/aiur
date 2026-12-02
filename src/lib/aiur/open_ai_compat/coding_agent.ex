defmodule Aiur.OpenAICompat.CodingAgent do
  @moduledoc """
  Direct OpenAI-compatible coding-agent adapter shared by registered provider
  instances. Provider differences are data in `Aiur.CodingAgent.backends/0`.
  """

  @behaviour Aiur.CodingAgent.Backend

  alias Aiur.OpenAICompat.{
    AccountGeneration,
    Checkpoint,
    Config,
    Conversation,
    ImageView,
    LiveTurn,
    MeterAdapter,
    OpenRouterTrace,
    Session,
    ToolCallParser,
    Tools,
    Transport,
    WorkspacePath
  }

  # Per-turn tool-round budget. OpenAI-compatible providers are the only
  # backends capped at this granularity; a full implementation turn
  # (investigation + planning + multi-file edits + running tests) can
  # legitimately spend well over 32 round-trips, which surfaced as
  # :tool_round_limit_exceeded on complex DeepSeek tickets. Kept a flat
  # constant rather than derived from agent.max_turns: max_turns caps the
  # number of *turns* in a run (a different axis, and nil when uncapped),
  # while this bounds round-trips inside a single turn. 256 is 8x the old
  # cap — headroom for full implementation turns while still guarding
  # against a runaway loop.
  @max_tool_rounds 256

  @impl true
  def start_session(workspace, opts) when is_binary(workspace) and is_list(opts) do
    with {:ok, expanded} <-
           WorkspacePath.validate_workspace(
             workspace,
             Keyword.get(opts, :workspace_root, Aiur.Config.workspace_root())
           ),
         {:ok, config} <- Config.resolve(opts),
         account_generation <-
           AccountGeneration.new_binding(
             config.backend,
             Keyword.get(opts, :account_generation_server, Aiur.ProviderAccountGeneration)
           ),
         thread_id <- "openai-compat-#{Ecto.UUID.generate()}",
         {:ok, pid} <-
           Session.start_link(%{
             account_generation: account_generation,
             config: config,
             messages: [],
             next_request_id: 1,
             thread_id: thread_id,
             turn_index: 0,
             workspace: expanded
           }) do
      session =
        Map.merge(account_generation, %{
          session_pid: pid,
          thread_id: thread_id,
          workspace: expanded,
          worker_host: Keyword.get(opts, :worker_host),
          resumed: false
        })

      :ok = AccountGeneration.bind(session)
      {:ok, session}
    end
  end

  @impl true
  def run_turn(%{session_pid: pid} = session, prompt, issue, opts)
      when is_pid(pid) and is_binary(prompt) and is_list(opts) do
    if Process.alive?(pid) do
      state = pid |> Session.get() |> begin_turn(prompt) |> OpenRouterTrace.start_turn(session, issue)
      emit(opts, LiveTurn.started(LiveTurn.identity(state)))

      run_loop(session, state, opts, 0) |> commit_turn(pid, session)
    else
      {:error, :session_closed}
    end
  end

  def run_turn(_session, _prompt, _issue, _opts), do: {:error, :invalid_session}

  @impl true
  def fork_capability, do: :history_copy

  @impl true
  defdelegate fork_session(session, request), to: Aiur.OpenAICompat.HistoryFork, as: :run

  @doc """
  Continue a turn a daemon handoff interrupted, without re-appending its prompt.

  The restored session already carries the interrupted turn's messages — the
  prompt and every tool result collected before the safe step boundary — so the
  loop resumes with the next provider request instead of starting a new turn.
  """
  @spec resume_handoff_turn(map(), keyword()) ::
          {:ok, map()} | {:paused, map()} | {:error, term()}
  def resume_handoff_turn(%{session_pid: pid} = session, opts) when is_pid(pid) and is_list(opts) do
    if Process.alive?(pid) do
      state = Session.get(pid)
      emit(opts, LiveTurn.started(LiveTurn.identity(state)))

      run_loop(session, state, opts, Map.get(state.config, :trace_round, 1) - 1) |> commit_turn(pid, session)
    else
      {:error, :session_closed}
    end
  end

  def resume_handoff_turn(_session, _opts), do: {:error, :invalid_session}

  @doc "Serialize the in-daemon conversation for a keep-agents handoff record."
  @spec handoff_state(map(), map() | nil) :: {:ok, map()} | {:error, term()}
  defdelegate handoff_state(session, state \\ nil), to: Aiur.OpenAICompat.Handoff, as: :snapshot

  @doc "Seed a fresh session from a handoff record's saved conversation."
  @spec adopt_handoff_session(map(), keyword()) :: {:ok, map()} | {:error, term()}
  defdelegate adopt_handoff_session(record, opts), to: Aiur.OpenAICompat.Handoff, as: :restore

  # A turn is admitted into the session agent before its first provider
  # request: the orchestrator keys the live turn on the turn-start update, and
  # the history a resumed turn continues from includes this prompt.
  defp begin_turn(state, prompt) do
    %{
      state
      | messages: state.messages ++ [%{"role" => "user", "content" => prompt}],
        turn_index: Map.get(state, :turn_index, 0) + 1
    }
  end

  defp commit_turn({:ok, state, completion}, pid, session) do
    Session.update(pid, fn _ -> state end)
    {:ok, Map.merge(session, %{result: :turn_completed, completion: completion})}
  end

  defp commit_turn({:paused, state, payload}, pid, session) do
    Session.update(pid, fn _ -> state end)
    {:paused, Map.put(payload, :session_id, session.thread_id)}
  end

  defp commit_turn({:error, state, reason}, pid, _session) do
    Session.update(pid, fn _ -> state end)
    {:error, reason}
  end

  @impl true
  def stop_session(%{session_pid: pid}) when is_pid(pid) do
    state = if Process.alive?(pid), do: Session.get(pid), else: %{}
    :ok = AccountGeneration.process_stopped(Map.get(state, :account_generation, %{}))
    :ok = Session.stop(pid)
    {:ok, :cleanup_proven}
  end

  def stop_session(_session), do: {:ok, :cleanup_proven}

  @impl true
  def normalize_event(event) when is_map(event) do
    event
    |> Map.put_new(:timestamp, DateTime.utc_now())
    |> Map.update(:raw, nil, &redact_raw/1)
  end

  @impl true
  def send_operator_message(%{session_pid: pid}, %{kind: :text, body: text})
      when is_pid(pid) and is_binary(text) do
    Agent.get_and_update(pid, fn state ->
      request_id = state.next_request_id
      next = %{state | next_request_id: request_id + 1, messages: state.messages ++ [%{"role" => "user", "content" => text}]}
      {{:ok, request_id}, next}
    end)
  catch
    :exit, _ -> {:error, :session_closed}
  end

  def send_operator_message(_session, _payload), do: {:error, :unsupported_payload}

  defp run_loop(_session, state, _opts, rounds) when rounds >= @max_tool_rounds,
    do: {:error, state, :tool_round_limit_exceeded}

  defp run_loop(session, state, opts, rounds) do
    state = %{state | config: OpenRouterTrace.request_config(state, rounds)}

    with :continue <- handoff_checkpoint(session, state),
         :continue <- pause_state(),
         {:ok, completion} <- provider_request(session, state) do
      completion = maybe_parse_text_tool_calls(completion, state.config)
      MeterAdapter.observe(completion, state, opts)
      emit_completion(completion, state, opts)
      state = Conversation.append_assistant(state, completion)

      case completion.tool_calls do
        [] -> finish_or_continue(session, state, completion, opts, rounds)
        calls -> run_tool_round(session, state, calls, opts, rounds)
      end
    else
      {:paused, payload} -> {:paused, state, payload}
      {:error, :rate_limited} -> {:paused, state, usage_limit_pause(state)}
      {:error, :credit_limited} -> {:paused, state, credit_limit_pause(state)}
      {:error, reason} -> {:error, state, reason}
    end
  end

  # In-process HTTP backends have no child process to hand over, so a daemon
  # handoff is honored here: the loop's own state is the conversation, and this
  # is the safe step boundary where it is consistent. A successful handoff parks
  # the runner until the daemon stops; an aborted preflight returns control and
  # the turn continues.
  defp handoff_checkpoint(session, state) do
    Aiur.AgentRunner.Handoff.mid_turn_checkpoint(session, state)
  end

  # An in-daemon provider request is a blocking HTTP call whose receive timeout is
  # minutes long, so a run loop sitting inside one cannot reach the step boundary
  # `handoff_checkpoint/2` honors: a keep-agents preflight would time out and
  # record the busy agent as a `:snapshot_timeout` fallback. The request therefore
  # runs in a child process and this loop keeps listening for the handoff barrier
  # while it waits — a hold that lands mid-request captures the state of the last
  # completed step (the conversation as it stood when this request was issued) and
  # the successor replays the request from that boundary (#7564). An aborted
  # preflight leaves the request ours to finish, so the turn continues with its
  # real completion.
  defp provider_request(session, state) do
    request = Task.async(fn -> Transport.complete(state.config, state.messages, Tools.specs(state.config.transport, state.config)) end)
    await_request(session, state, request)
  end

  defp await_request(session, state, %Task{ref: ref} = request) do
    receive do
      {^ref, result} ->
        Process.demonitor(ref, [:flush])
        result

      {:DOWN, ^ref, :process, _pid, reason} ->
        {:error, {:provider_request_exit, reason}}

      :handoff_hold ->
        Process.put(:handoff_hold, true)
        await_request(session, state, request)

      :handoff_abort ->
        Process.delete(:handoff_hold)
        await_request(session, state, request)

      {:handoff_abort, from, abort_ref} ->
        Process.delete(:handoff_hold)
        send(from, {:handoff_aborted, abort_ref})
        await_request(session, state, request)

      {:handoff_snapshot, from, snapshot_ref} ->
        # `capture/4` parks this process until the daemon stops or the preflight
        # aborts; on abort the in-flight request is still ours to finish.
        if Process.get(:handoff_hold), do: Aiur.AgentRunner.Handoff.capture(session, state, from, snapshot_ref)
        await_request(session, state, request)
    end
  end

  # A 429 is a quota event, and quota events have a home: the
  # `usage_limit_exhausted` pause, which records the backend in
  # `model-usage.json` with its reset and raises the existing quota alert, so
  # the next claim falls through to the next `agent.priority` route and
  # self-heals when the window rolls. Previously an OpenAI-compatible backend
  # surfaced 429 as an anonymous error, so an exhausted account was never
  # recorded and the fallback order never engaged for these backends at all
  # (#1923). Every other transport failure keeps its reason untouched and is
  # classified for disposition by `Aiur.CodingAgent.RouteFailure` at the alert
  # layer — in particular a transient outage is never written to the ledger.
  defp usage_limit_pause(state) do
    %{kind: :usage_limit_exhausted, reason: :usage_limit_exhausted, backend: Map.get(state.config, :backend)}
  end

  # A 402 "more credits or fewer max_tokens" that survived `Transport`'s
  # smaller-`max_tokens` retry is a provider *credit* condition, not an agent
  # failure: no retry of the same request can succeed until the account is
  # funded. It pauses the route exactly as a spent quota does — the backend
  # lands in `model-usage.json`, so the next claim falls through to the next
  # `agent.priority` route and this claim keeps its ticket — and
  # `Aiur.AgentRunner.TurnAlerts` raises `system.provider.credit_limited`,
  # which names the fix. Reporting it as an error instead retried the whole
  # fleet into `agent:error` with every claim released (#7514).
  defp credit_limit_pause(state) do
    %{
      kind: :usage_limit_exhausted,
      reason: :credit_limited,
      credit_limited: true,
      backend: Map.get(state.config, :backend)
    }
  end

  defp finish_or_continue(session, state, completion, opts, rounds) do
    case Checkpoint.deliver(state, %{kind: :notification, method: "response/completed"}, opts) do
      {:delivered, state} ->
        run_loop(session, state, opts, rounds + 1)

      {:noop, state} ->
        emit(opts, LiveTurn.completed(completion, LiveTurn.identity(state)))
        {:ok, state, completion}
    end
  end

  defp run_tool_round(session, state, calls, opts, rounds) do
    case execute_tools(state, calls, opts) do
      {:ok, next} ->
        # A pause landing between the last tool result and here must keep the
        # state the tool results were appended to, or the round is replayed.
        case pause_state() do
          :continue -> run_loop(session, next, opts, rounds + 1)
          {:paused, payload} -> {:paused, next, payload}
        end

      {:paused, current, payload} ->
        {:paused, current, payload}
    end
  end

  defp config_sandbox(state), do: Map.get(state.config, "command_sandbox", Map.get(state.config, :command_sandbox))

  defp execute_tools(state, calls, opts) do
    calls
    |> Enum.reduce({state, nil, []}, fn call, {current, pending_pause, deliveries} ->
      emit(opts, %{
        event: :tool_call,
        payload: %{id: call.id, name: call.name, arguments: display_arguments(call.arguments)}
      })

      result =
        case Tools.decode_and_validate(call.name, call.arguments) do
          {:ok, arguments} ->
            Tools.execute(
              call.name,
              arguments,
              %{
                workspace: current.workspace,
                tool_executor: Keyword.get(opts, :tool_executor),
                image_input: get_in(current.config, [:quirks, :image_input]) == true
              },
              Keyword.put(opts, :command_sandbox, config_sandbox(current))
            )

          {:error, reason} ->
            %{
              "success" => false,
              "output" => "invalid arguments: #{Tools.format_validation_error(reason)}"
            }
        end

      output = stringify_output(result["output"])
      success = result["success"] == true

      emit(opts, %{event: :tool_result, payload: %{id: call.id, name: call.name, output: output, success: success}})

      current =
        current
        |> Conversation.append_tool_result(call, output)
        |> queue_image(call, arguments_path(call), result["image"])

      {current, deliveries} =
        Checkpoint.defer(
          current,
          %{kind: :tool_result, method: "tool/result"},
          deliveries,
          opts
        )

      pending_pause =
        case pause_state() do
          :continue -> pending_pause
          {:paused, payload} -> pending_pause || payload
        end

      {current, pending_pause, deliveries}
    end)
    |> case do
      {current, pending_pause, deliveries} ->
        current = Checkpoint.flush(current, deliveries, opts)
        current = flush_images(current)

        if is_nil(pending_pause),
          do: {:ok, current},
          else: {:paused, current, pending_pause}
    end
  end

  # Images ride in a user message, which chat APIs only accept after every tool
  # result of the round, so they queue on the state and flush at round end.
  defp queue_image(state, _call, _path, nil), do: state

  defp queue_image(state, _call, path, image),
    do: Map.update(state, :pending_images, [{path, image}], &(&1 ++ [{path, image}]))

  defp flush_images(%{pending_images: [_ | _] = images} = state) do
    messages = Enum.map(images, fn {path, image} -> ImageView.message(state.config.transport, path, image) end)
    %{state | messages: state.messages ++ messages} |> Map.delete(:pending_images)
  end

  defp flush_images(state), do: state

  defp arguments_path(call), do: display_arguments(call.arguments)["path"]

  defp emit_completion(completion, state, opts) do
    if is_binary(completion.reasoning) and completion.reasoning != "" do
      emit(opts, %{event: :reasoning, payload: %{id: completion.id, text: completion.reasoning}})
    end

    if is_binary(completion.text) and completion.text != "" do
      emit(opts, %{event: :assistant, payload: %{id: completion.id, text: completion.text}})
    end

    if is_map(completion.usage) do
      account_generation = AccountGeneration.snapshot(state.account_generation)

      emit(opts, %{
        event: :usage,
        request_id: completion.id,
        model: completion.model,
        provider: completion.provider,
        upstream_provider: Map.get(completion, :upstream_provider),
        account_generation: account_generation,
        usage: completion.usage,
        payload: %{
          "usage" => completion.usage,
          "request_id" => completion.id,
          "model" => completion.model,
          "provider" => completion.provider,
          "upstream_provider" => Map.get(completion, :upstream_provider),
          # The daemon made this request, so its completion time is a trusted occurrence time (#7958).
          "completed_at" => DateTime.utc_now()
        }
      })
    end
  end

  defp emit(opts, event) do
    event = normalize_event(event)
    Keyword.get(opts, :on_message, fn _ -> :ok end).(event)
  end

  defp maybe_parse_text_tool_calls(%{tool_calls: []} = completion, %{quirks: %{text_tool_fallback: true}}) do
    case ToolCallParser.parse(completion.text) do
      [] -> completion
      calls -> %{completion | tool_calls: calls}
    end
  end

  defp maybe_parse_text_tool_calls(completion, _config), do: completion

  defp pause_state do
    receive do
      {:pause_agent, request_id} -> {:paused, %{reason: :operator_pause, request_id: request_id}}
      {:pause_agent, request_id, generation} -> {:paused, %{reason: :operator_pause, request_id: request_id, generation: generation}}
      {:agent_queue_updated, _identifier, _item_id, _deliver_now?} -> pause_state()
      {:agent_queue_updated, _identifier, _item_id} -> pause_state()
    after
      0 -> :continue
    end
  end

  defp display_arguments(arguments) when is_map(arguments), do: arguments

  defp display_arguments(arguments) when is_binary(arguments) do
    case Jason.decode(arguments) do
      {:ok, decoded} when is_map(decoded) -> decoded
      _ -> %{}
    end
  end

  defp display_arguments(_), do: %{}

  defp stringify_output(output) when is_binary(output), do: output
  defp stringify_output(output), do: Jason.encode!(output)

  defp redact_raw(raw) when is_binary(raw), do: Aiur.SecretRedactor.redact(raw)
  defp redact_raw(_), do: nil
end
