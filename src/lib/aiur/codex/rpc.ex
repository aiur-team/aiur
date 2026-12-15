defmodule Aiur.Codex.Rpc do
  @moduledoc """
  Codex-specific startup RPC helpers layered over the shared app-server RPC.
  """

  require Logger

  alias Aiur.AppServer.Rpc, as: AppServerRpc
  alias Aiur.AppServer.Rpc.StreamDiagnostics
  alias Aiur.AppServer.Transport
  alias Aiur.Codex.StartupFailure
  alias Aiur.Config

  @cold_start_response_timeout_ms 30_000

  @spec send_message(port() | pid(), map()) :: true
  def send_message(port, message), do: AppServerRpc.send_line(port, message)

  @spec await_startup_response(port() | pid(), integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def await_startup_response(port, request_id, opts \\ []) do
    timeout_ms = Keyword.get_lazy(opts, :timeout_ms, &startup_response_timeout_ms/0)
    started_at = System.monotonic_time(:millisecond)

    case await_response(port, request_id, timeout_ms, opts) do
      {:error, :response_timeout} ->
        method = if is_binary(opts[:method]), do: opts[:method], else: :unknown
        elapsed_ms = System.monotonic_time(:millisecond) - started_at
        diagnostic = port |> StreamDiagnostics.recent_text() |> StartupFailure.safe_excerpt()

        Logger.warning("Codex app-server startup response timed out: method=#{method} request_id=#{request_id} elapsed_ms=#{elapsed_ms} recent output=#{inspect(diagnostic)}")

        {:error, {:response_timeout, %{method: method, elapsed_ms: elapsed_ms, stderr: diagnostic}}}

      result ->
        result
    end
  end

  @spec await_response(port() | pid(), integer(), non_neg_integer(), keyword()) :: {:ok, map()} | {:error, term()}
  def await_response(port, request_id, timeout_ms, opts \\ []) do
    on_notification = Keyword.get(opts, :on_notification, fn _payload -> :ignore end)
    sensitive_response? = Keyword.get(opts, :sensitive_response?, false)
    AppServerRpc.with_timeout_response(port, request_id, timeout_ms, "", "Codex", on_notification, sensitive_response?)
  end

  @spec startup_response_timeout_ms(non_neg_integer()) :: non_neg_integer()
  def startup_response_timeout_ms(read_timeout_ms \\ Config.agent_read_timeout_ms()) do
    max(read_timeout_ms, @cold_start_response_timeout_ms)
  end

  @doc false
  @spec recover_startup_exit(port() | pid(), term()) :: term()
  def recover_startup_exit(port, :port_closed) do
    collect_startup_exit(port, System.monotonic_time(:millisecond) + 100, "")
  end

  def recover_startup_exit(port, {:response_error, _} = reason) when is_pid(port) do
    case collect_startup_exit(port, System.monotonic_time(:millisecond) + 100, "") do
      :port_closed -> reason
      exit -> exit
    end
  end

  def recover_startup_exit(_port, reason), do: reason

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

      {^port, {:transport_error, reason}} ->
        if pending != "", do: StreamDiagnostics.record(port, pending)
        reason
    after
      max(0, deadline - System.monotonic_time(:millisecond)) -> :port_closed
    end
  end
end
