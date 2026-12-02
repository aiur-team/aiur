defmodule Aiur.Executor.Fork do
  @moduledoc "Answer a question from a read-only native fork of the live Executor."

  alias Aiur.Executor.{Claims, HarnessSession}
  alias Aiur.Harness

  @timeout_ms 60_000
  @backend %{"claude" => "claude-repl", "codex" => "codex"}

  @doc """
  Ask the current owner's recorded session without waking it.

  Returns the answer, fork id and usage. Only one question per Executor consumer
  can run at a time. Options include `:max_turns` and `:timeout_ms` (up to 60 seconds).
  """
  @spec query(String.t(), keyword()) :: {:ok, %{answer: String.t(), fork_id: String.t(), usage: map()}} | {:error, :fork_busy | :executor_fork_unavailable}
  def query(question, opts \\ []) when is_binary(question) do
    with {:ok, %{"id" => consumer_id} = owner} <- Claims.owner(opts),
         %{"state" => "live", "harness" => harness, "session_id" => id, "cwd" => cwd} = handle <- HarnessSession.for_owner(owner),
         {:ok, backend} <- Map.fetch(@backend, harness),
         true <- is_binary(cwd) and Path.type(cwd) == :absolute do
      session = %{thread_id: id, workspace: cwd, fork_config_dir: handle["config_dir"], fork_options: native_options(opts)}
      ref = %{id: {:executor, consumer_id}, backend: backend, session: session}
      Harness.fork(ref, question, max_turns: Keyword.get(opts, :max_turns, 6), timeout_ms: timeout(opts))
    end
    |> normalize()
  end

  defp native_options(opts) do
    aiur_env = for {name, _value} <- System.get_env(), String.starts_with?(name, "AIUR_"), do: name

    opts
    |> Keyword.take([:claude_executable, :codex_executable])
    |> Keyword.merge(env_drop: aiur_env ++ ~w(CLAUDE_CONFIG_DIR CODEX_HOME), claude_output_format: :json)
  end

  defp timeout(opts) do
    case Keyword.get(opts, :timeout_ms, @timeout_ms) do
      timeout when is_integer(timeout) -> min(timeout, @timeout_ms)
      invalid -> invalid
    end
  end

  defp normalize({:ok, _answer} = result), do: result
  defp normalize({:error, :fork_busy} = result), do: result
  defp normalize(_unavailable), do: {:error, :executor_fork_unavailable}
end
