defmodule Aiur.Harness.NativeFork do
  @moduledoc false

  alias Aiur.AgentEnvironment
  alias Aiur.AgentEnvironment.Names
  alias Aiur.CodingAgent.Backend
  alias VoiceConverse.AgentFork

  @spec run(:claude_code | :codex, Backend.session(), Backend.fork_request()) :: Backend.fork_result()
  def run(harness, %{thread_id: id, workspace: cwd} = session, %{read_only: true, timeout_ms: timeout, max_turns: turns, prompt: prompt})
      when is_binary(id) and is_binary(cwd) and is_binary(prompt) and is_integer(timeout) and timeout > 0 and is_integer(turns) and turns > 0 do
    if is_nil(session[:worker_host]) do
      handle = %{harness: harness, session_id: id, cwd: cwd, config_dir: session[:fork_config_dir]}
      opts = fork_options(harness, session, id, turns, timeout)

      with {:ok, ref} <- AgentFork.fork(handle, prompt, opts), do: result(ref, harness, id, timeout)
    else
      {:error, :remote_session}
    end
  end

  def run(_harness, _session, _request), do: {:error, :invalid_fork_request}

  @doc "Resolve a fork profile from the environment used for the parent session."
  @spec config_dir(:claude_code | :codex, [{String.t(), String.t() | false}]) :: Path.t() | nil
  def config_dir(harness, env) do
    {name, default_dir} = profile(harness)

    case List.keyfind(env, name, 0) do
      {^name, dir} when is_binary(dir) -> dir
      {^name, false} -> Path.expand(default_dir)
      nil -> System.get_env(name)
    end
  end

  defp profile(:claude_code), do: {"CLAUDE_CONFIG_DIR", "~/.claude"}
  defp profile(:codex), do: {"CODEX_HOME", "~/.codex"}

  defp fork_options(harness, session, id, turns, timeout) do
    opts = session[:fork_options] || []

    drop =
      Names.operator_only() ++
        Names.github_credential() ++ Names.erlang_distribution() ++ AgentEnvironment.app_credential_env_names() ++ AgentEnvironment.provider_credential_env_names()

    Keyword.merge(opts, max_turns: turns, timeout_ms: timeout, lock_key: {harness, id}, reply_to: self(), env_drop: drop ++ Keyword.get(opts, :env_drop, []))
  end

  defp result(ref, harness, parent_id, timeout) do
    receive do
      {:fork_answer, ^ref, text, :native, %{session_id: fork_id} = usage} when is_binary(fork_id) and fork_id != parent_id ->
        {:ok, %{answer: text, fork_id: fork_id, usage: fork_usage(harness, usage)}}

      {:fork_answer, ^ref, _text, :native, _usage} ->
        {:error, :fork_not_isolated}

      {:fork_failed, ^ref, reason} ->
        {:error, reason}
    after
      timeout + 1_000 -> {:error, :timeout}
    end
  end

  # Claude includes the parent's accumulated spend. Only use incremental token usage where provided.
  defp fork_usage(:claude_code, usage), do: Map.delete(usage, :cost_usd)
  defp fork_usage(:codex, %{tokens: %{"last" => tokens}} = usage), do: %{usage | tokens: tokens}
  defp fork_usage(:codex, usage), do: usage
end
