defmodule Aiur.AppServer.Rpc.Await do
  @moduledoc false

  alias Aiur.AppServer.Rpc
  alias Aiur.AppServer.Rpc.StreamDiagnostics
  alias Aiur.AppServer.Transport

  @spec response(port() | pid(), integer(), non_neg_integer(), String.t(), String.t(), Rpc.notification_handler(), boolean()) ::
          {:ok, map()} | {:error, term()}
  def response(port, request_id, timeout_ms, pending_line, backend_label, on_notification, sensitive_response?) do
    receive do
      {^port, {:data, {:eol, chunk}}} ->
        handle_eol(
          port,
          request_id,
          timeout_ms,
          pending_line <> to_string(chunk),
          backend_label,
          on_notification,
          sensitive_response?
        )

      {^port, {:data, {:noeol, chunk}}} ->
        response(
          port,
          request_id,
          timeout_ms,
          pending_line <> to_string(chunk),
          backend_label,
          on_notification,
          sensitive_response?
        )

      {^port, {:exit_status, status}} ->
        record_pending(port, pending_line, sensitive_response?)
        {:error, {:port_exit, status}}

      {^port, {:transport_error, reason}} ->
        record_pending(port, pending_line, sensitive_response?)
        {:error, reason}

      {:DOWN, _ref, :port, ^port, reason} ->
        record_pending(port, pending_line, sensitive_response?)
        {:error, {:port_exit, reason}}

      {:DOWN, _ref, :process, ^port, reason} ->
        record_pending(port, pending_line, sensitive_response?)
        {:error, {:relay_exit, relay_exit_reason(reason)}}

      {:EXIT, ^port, reason} ->
        record_pending(port, pending_line, sensitive_response?)
        {:error, {:port_exit, reason}}
    after
      timeout_ms ->
        retain_timeout(port, request_id, pending_line, sensitive_response?)
    end
  end

  defp handle_eol(port, request_id, timeout_ms, complete_line, backend_label, on_notification, sensitive_response?) do
    if Rpc.discard_late_sensitive_response?(port, complete_line) do
      log_discarded_sensitive_response(complete_line, backend_label)
      :ok = Transport.acknowledge(port)
      response(port, request_id, timeout_ms, "", backend_label, on_notification, sensitive_response?)
    else
      Rpc.handle_response(
        port,
        request_id,
        complete_line,
        timeout_ms,
        backend_label,
        on_notification,
        sensitive_response?
      )
    end
  end

  defp retain_timeout(port, request_id, pending_line, true) do
    Rpc.retain_late_sensitive_response(port, request_id, pending_line != "")
    {:error, :response_timeout}
  end

  defp retain_timeout(_port, _request_id, _pending_line, false), do: {:error, :response_timeout}

  defp record_pending(_port, _line, true), do: :ok
  defp record_pending(_port, "", false), do: :ok
  defp record_pending(port, line, false), do: StreamDiagnostics.record(port, line)

  defp relay_exit_reason(reason) when is_atom(reason), do: reason

  defp relay_exit_reason({:shutdown, {:relay_send_failed, operation, reason}}) when is_atom(operation) and is_atom(reason),
    do: {:relay_send_failed, operation, reason}

  defp relay_exit_reason(_reason), do: :unknown

  defp log_discarded_sensitive_response(data, backend_label) do
    case Jason.decode(data) do
      {:ok, _payload} -> :ok
      {:error, _reason} -> Rpc.log_non_json_stream_line(data, "response stream", backend_label, sensitive_response?: true)
    end
  end
end
