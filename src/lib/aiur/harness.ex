defmodule Aiur.Harness do
  @moduledoc "Read-only side questions on isolated copies of worker sessions."

  alias Aiur.CodingAgent.{Backend, Registry}
  alias Aiur.Harness.{ForkReplay, ForkUsage}

  @type agent_ref :: %{id: term(), backend: String.t(), session: Backend.session()}

  @doc "Report the fork mode of a registered backend."
  @spec fork_capability(String.t()) :: Backend.fork_mode() | {:error, :unknown_backend}
  def fork_capability(backend) do
    with {:ok, adapter} <- adapter(backend), do: mode(adapter)
  end

  @doc """
  Answer in a separate read-only fork, with at most one concurrent fork per worker.

  Replay accepts a same-model, tool-free `:replay_model` callback, a
  `:replay_context` reader given the transcript-entry limit and a `:briefing`.
  """
  @spec fork(agent_ref(), String.t(), keyword()) :: Backend.fork_result()
  def fork(%{id: id, backend: backend, session: session}, prompt, opts \\ []) when not is_nil(id) and is_binary(prompt) do
    with {:ok, adapter} <- adapter(backend),
         {:ok, request} <- request(prompt, opts) do
      mode = mode(adapter)
      started = System.monotonic_time(:millisecond)
      lock = {{__MODULE__, id}, self()}
      result = :global.trans(lock, fn -> bounded(mode, adapter, session, request, opts) end, [node()], 0)
      report(result, mode, backend, session, started)
    end
  end

  defp request(prompt, opts) do
    timeout = Keyword.get(opts, :timeout_ms, 60_000)
    turns = Keyword.get(opts, :max_turns, 6)

    if is_integer(timeout) and timeout > 0 and is_integer(turns) and turns > 0 do
      {:ok, %{prompt: prompt, read_only: true, max_turns: turns, timeout_ms: timeout}}
    else
      {:error, :invalid_fork_request}
    end
  end

  defp adapter(backend) do
    case Map.fetch(Registry.entries(), backend) do
      {:ok, %{adapter: adapter}} -> {:ok, Code.ensure_loaded!(adapter)}
      :error -> {:error, :unknown_backend}
    end
  end

  defp mode(adapter) do
    if function_exported?(adapter, :fork_capability, 0) and function_exported?(adapter, :fork_session, 2),
      do: adapter.fork_capability(),
      else: :replay
  end

  # Fork adapters own their deadline and clean up any child processes before returning.
  defp bounded(mode, adapter, session, request, opts) when mode in [:native, :history_copy], do: invoke(adapter, session, request, opts)

  defp bounded(_mode, adapter, session, request, opts) do
    task = Task.async(fn -> invoke(adapter, session, request, opts) end)

    case Task.yield(task, request.timeout_ms) || Task.shutdown(task, :brutal_kill) do
      {:ok, result} -> result
      nil -> {:error, :timeout}
    end
  end

  defp invoke(adapter, session, request, opts) do
    if function_exported?(adapter, :fork_capability, 0) and function_exported?(adapter, :fork_session, 2),
      do: adapter.fork_session(session, request),
      else: ForkReplay.run(request, opts)
  rescue
    _ -> {:error, :fork_failed}
  catch
    :exit, _ -> {:error, :fork_failed}
  end

  defp report(:aborted, _mode, _backend, _session, _started), do: {:error, :fork_busy}

  defp report(result, mode, backend, session, started) do
    {status, usage} =
      case result do
        {:ok, %{usage: usage}} -> {:ok, Map.put(usage, :origin, :fork)}
        {:error, _} -> {:error, %{}}
      end

    :telemetry.execute(
      [:aiur, :harness, :fork],
      %{duration_ms: System.monotonic_time(:millisecond) - started, cost_usd: usage[:cost_usd]},
      %{mode: mode, backend: backend, status: status, origin: :fork, usage: usage}
    )

    case result do
      {:ok, fork} ->
        ForkUsage.record(backend, session, fork.fork_id, usage)
        {:ok, %{fork | usage: usage}}

      error ->
        error
    end
  end
end
