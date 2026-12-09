defmodule VoiceConverse.AgentFork.ClaudeCode do
  @moduledoc """
  Native Claude Code fork: `claude -p --resume <id> --fork-session` in print mode.

  `--fork-session` gives the copy a new session id, so the parent's history is not touched;
  `--no-session-persistence` keeps the copy from writing a session file. Forking copies history,
  not the filesystem, and the copy runs in the parent's worktree, so write refusal is required:
  plan mode (passed explicitly, a fork does not restore it), read tools only, no MCP, and no one
  to approve a prompt. The read-only flags are recent, so the CLI's `--help` is probed once per
  executable; if one is missing the fork is refused with `{:error, :unsafe_cli}` rather than run
  with fewer limits.
  """

  @behaviour VoiceConverse.AgentFork

  alias VoiceConverse.AgentFork
  alias VoiceConverse.AgentFork.{Handle, OsProcess}

  # The flags that keep the fork read-only, hook-free and unpersisted. `--max-turns` is a cost
  # limit and is left out: the CLI accepts it but does not list it in `--help`.
  @required_flags ~w(--resume --fork-session --no-session-persistence --permission-mode --tools
                     --disallowedTools --strict-mcp-config --settings --permission-prompts --input-format
                     --output-format --include-partial-messages --verbose)

  # Hooks are arbitrary shell commands with write and network access; none may run in the fork.
  # (`--bare` also skips hooks, but it ignores the user's OAuth login.)
  @no_hooks ~s({"disableAllHooks":true})
  @probe_timeout_ms 5_000

  @impl true
  def mode, do: :native

  @doc "The exact argv of a fork of `session_id`."
  @spec argv(String.t(), pos_integer()) :: [String.t()]
  def argv(session_id, max_turns) do
    read_only_args(session_id, max_turns) ++
      ["--input-format", "stream-json", "--output-format", "stream-json", "--include-partial-messages", "--verbose"]
  end

  defp read_only_args(session_id, max_turns) do
    ["-p", "--resume", session_id, "--fork-session", "--no-session-persistence"] ++
      ["--permission-mode", "plan", "--tools", "Read,Grep,Glob", "--disallowedTools", "mcp__*"] ++
      [
        "--strict-mcp-config",
        "--settings",
        @no_hooks,
        "--permission-prompts",
        "none",
        "--max-turns",
        Integer.to_string(max_turns)
      ]
  end

  @impl true
  def preflight(%{session_id: id, cwd: cwd} = handle, opts) when is_binary(cwd) do
    with true <- Handle.valid_session_id?(:claude_code, id) || {:error, :invalid_handle},
         {:ok, exe} <- executable(opts) do
      timeout = min(@probe_timeout_ms, Keyword.get(opts, :timeout_ms, @probe_timeout_ms))
      probe(exe, env(handle, opts), cwd, timeout)
    end
  end

  def preflight(_handle, _opts), do: {:error, :invalid_handle}

  @impl true
  def run(handle, question, ctx) do
    {:ok, exe} = executable(ctx.opts)
    started = System.monotonic_time(:millisecond)
    {exe, args, stdin} = invocation(exe, handle.session_id, AgentFork.native_prompt(question), ctx.opts)
    {port, os_pid} = OsProcess.open(exe, args, env(handle, ctx.opts), handle.cwd)

    try do
      Port.command(port, stdin)

      OsProcess.collect(
        port,
        ctx,
        %{started: started, first_token_ms: nil, requests: %{}, active_request: nil},
        &handle_message/2
      )
    after
      # The stream-json process waits for more input after its answer; the group kill ends it.
      OsProcess.stop(port, os_pid)
    end
  end

  defp invocation(exe, session_id, prompt, opts) do
    turns = AgentFork.max_turns(opts)

    if Keyword.get(opts, :claude_output_format) == :json do
      args = read_only_args(session_id, turns) ++ ["--output-format", "json"]
      # Plain print mode reads to EOF. Forward exactly the prompt bytes and close
      # the pipe so the question stays out of process arguments.
      pipe = ~s(size=$1; shift; head -c "$size" | "$@")
      {"/bin/sh", ["-c", pipe, "claude-fork", Integer.to_string(byte_size(prompt)), exe | args], prompt}
    else
      input = %{type: "user", message: %{role: "user", content: [%{type: "text", text: prompt}]}}
      {exe, argv(session_id, turns), [Jason.encode_to_iodata!(input), ?\n]}
    end
  end

  defp handle_message(%{"type" => "stream_event", "event" => event}, acc), do: {:cont, stream_event(event, acc)}

  defp handle_message(%{"type" => "result"} = result, acc) do
    finish(result, acc)
  end

  defp handle_message(_message, acc), do: {:cont, acc}

  defp stream_event(%{"type" => "message_start", "message" => %{"id" => id, "model" => model, "usage" => usage}}, acc)
       when is_binary(id) and is_map(usage) do
    %{acc | active_request: id, requests: Map.put(acc.requests, id, %{id: id, model: model, tokens: usage})}
  end

  defp stream_event(%{"type" => "message_delta", "usage" => usage}, %{active_request: id} = acc)
       when is_binary(id) and is_map(usage) do
    update_in(acc.requests[id].tokens, &Map.merge(&1, usage))
  end

  defp stream_event(
         %{"type" => "content_block_delta", "delta" => %{"type" => "text_delta"}},
         %{first_token_ms: nil} = acc
       ) do
    %{acc | first_token_ms: System.monotonic_time(:millisecond) - acc.started}
  end

  defp stream_event(_event, acc), do: acc

  defp finish(result, acc) do
    usage = %{
      session_id: result["session_id"],
      tokens: result["usage"],
      requests: Map.values(acc.requests),
      cost_usd: result["total_cost_usd"],
      first_token_ms: acc.first_token_ms,
      duration_ms: System.monotonic_time(:millisecond) - acc.started
    }

    case result do
      %{"subtype" => "success", "is_error" => false, "result" => text} when is_binary(text) ->
        {:halt, {:ok, text, usage}}

      _ ->
        {:halt, {:error, {:claude_result, result["subtype"]}}}
    end
  end

  defp env(%{config_dir: dir}, opts) when is_binary(dir), do: AgentFork.child_env(opts, [{"CLAUDE_CONFIG_DIR", dir}])
  defp env(_handle, opts), do: AgentFork.child_env(opts, [])

  defp executable(opts) do
    case System.find_executable(Keyword.get(opts, :claude_executable, "claude")) do
      nil -> {:error, :cli_not_found}
      exe -> {:ok, exe}
    end
  end

  # Only a passing probe is cached: a failed one (a CLI mid-update, say) is retried next time.
  defp probe(exe, env, cwd, timeout) do
    key = {__MODULE__, :probe, exe}

    if :persistent_term.get(key, false) do
      :ok
    else
      with :ok <- probe_help(exe, env, cwd, timeout), do: :persistent_term.put(key, true)
    end
  end

  defp probe_help(exe, env, cwd, timeout) do
    case OsProcess.run(exe, ["--help"], env, cwd, timeout) do
      {:ok, help, 0} -> if Enum.all?(@required_flags, &flag_listed?(help, &1)), do: :ok, else: {:error, :unsafe_cli}
      {:error, :timeout} when timeout < @probe_timeout_ms -> {:error, :timeout}
      _ -> {:error, :unsafe_cli}
    end
  end

  defp flag_listed?(help, flag), do: Regex.match?(~r/(?<![\w-])#{Regex.escape(flag)}(?![\w-])/, help)
end
