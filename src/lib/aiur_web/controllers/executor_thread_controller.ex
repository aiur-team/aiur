defmodule AiurWeb.ExecutorThreadController do
  @moduledoc "The operator↔Executor thread API for host apps (see `Aiur.Executor.Thread`)."
  use Phoenix.Controller, formats: [:json]

  alias Aiur.Executor.{Thread, ThreadGrant, ThreadMedia}
  alias Aiur.Orchestrator.OperatorMessages.Snapshot
  alias AiurWeb.{CommandMediaResponse, EndpointConfig, ExecutorThreadAuth}
  alias Plug.Conn

  plug(:no_store)

  @default_limit 50
  @maximum_limit 200
  @maximum_text_bytes 32_768
  @maximum_request_id_bytes 128

  @spec show(Conn.t(), map()) :: Conn.t()
  def show(conn, _params), do: json(conn, Thread.info(thread_opts()))

  @spec index(Conn.t(), map()) :: Conn.t()
  def index(conn, params) do
    with {:ok, after_pos} <- integer(params["after"], 0, 0, nil),
         {:ok, limit} <- integer(params["limit"], @default_limit, 1, @maximum_limit),
         {:ok, page} <- Thread.messages(after_pos, limit, principal(conn), queued_fun: queued_fun()) do
      json(conn, page)
    else
      {:error, :invalid} -> error(conn, 422, "invalid_params", "after must be a position and limit 1-#{@maximum_limit}")
      {:error, _reason} -> error(conn, 503, "thread_unavailable", "The Executor thread could not be read")
    end
  end

  @spec create(Conn.t(), map()) :: Conn.t()
  def create(conn, params) do
    with {:ok, text} <- text(params["text"]),
         {:ok, request_id} <- request_id(params["client_request_id"]),
         opts <- thread_opts() |> Keyword.put(:attachments, params["attachments"] || []) |> Keyword.put(:media_opts, media_opts()),
         {:ok, message} <- Thread.send(text, request_id, opts) do
      conn |> put_status(202) |> json(%{message: message})
    else
      {:error, :invalid_text} ->
        error(conn, 422, "invalid_text", "text must be 1-#{@maximum_text_bytes} bytes")

      {:error, :invalid_request_id} ->
        error(conn, 422, "invalid_client_request_id", "client_request_id must be 1-#{@maximum_request_id_bytes} bytes")

      {:error, {:message_id_conflict, _id}} ->
        error(conn, 409, "client_request_id_conflict", "client_request_id was already used for different text")

      {:error, {:executor_unavailable, reason}} ->
        conn
        |> put_status(409)
        |> json(%{error: %{code: "executor_unavailable", message: "The Executor cannot accept the message", reason: Atom.to_string(reason)}})

      {:error, {:wake_unavailable, _request_id}} ->
        error(conn, 503, "wake_unavailable", "Retry with the same client_request_id to record the Executor wake")

      {:error, {:queue_full, _capacity}} ->
        error(conn, 503, "queue_full", "The Executor message queue is full")

      {:error, :too_many_attachments} ->
        error(conn, 422, "invalid_attachments", "A message may include at most 8 attachments")

      {:error, :invalid_attachments} ->
        error(conn, 422, "invalid_attachments", "attachments must reference uploaded files")

      {:error, :attachment_unknown} ->
        error(conn, 422, "attachment_unknown", "An upload is missing or invalid")

      {:error, _reason} ->
        error(conn, 503, "send_failed", "The message was not queued; retry with the same client_request_id")
    end
  end

  @spec upload(Conn.t(), map()) :: Conn.t()
  def upload(conn, %{"file" => %Plug.Upload{} = file}) do
    case ThreadMedia.upload(file, media_opts()) do
      {:ok, upload} -> conn |> put_status(201) |> json(upload)
      {:error, :unsupported_attachment_type} -> error(conn, 415, "unsupported_attachment_type", "Only supported image, audio and video files can be uploaded")
      {:error, :upload_too_large} -> error(conn, 413, "attachment_too_large", "The attachment is empty or exceeds its media size limit")
      {:error, _reason} -> error(conn, 422, "invalid_upload", "The upload could not be stored")
    end
  end

  def upload(conn, _params), do: error(conn, 422, "invalid_upload", "multipart field `file` is required")

  @spec attachment(Conn.t(), map()) :: Conn.t()
  def attachment(conn, %{"attachment_id" => attachment_id}) do
    result =
      case ThreadMedia.find(attachment_id, media_opts()) do
        {:ok, item} -> {:ok, item}
        :error -> {:error, :not_found}
      end

    CommandMediaResponse.respond(conn, result)
  end

  @spec method_not_allowed(Conn.t(), map()) :: Conn.t()
  def method_not_allowed(conn, _params), do: conn |> put_resp_header("allow", "GET, POST") |> put_status(405) |> json(%{error: %{code: "method_not_allowed"}})

  @spec mint_grant(Conn.t(), map()) :: Conn.t()
  def mint_grant(conn, params) do
    with {:ok, secret} <- ExecutorThreadAuth.signing_secret(conn),
         {:ok, %{token: token, grant: grant}} <- ThreadGrant.mint(params["subject"], secret: secret, expires_in: params["ttl_s"] || 900) do
      conn |> put_status(201) |> json(%{token: token, expires_at: DateTime.to_iso8601(grant.expires_at)})
    else
      :error -> error(conn, 503, "executor_thread_grant_unconfigured", "This instance cannot issue thread grants")
      {:error, :invalid_grant} -> error(conn, 422, "invalid_grant", "subject is required and ttl_s must be 1-86400")
    end
  end

  defp thread_opts, do: EndpointConfig.get(:executor_thread_opts, [])
  defp media_opts, do: EndpointConfig.get(:executor_thread_media_opts, [])

  defp queued_fun do
    EndpointConfig.get(:executor_thread_queued_fun, fn -> Snapshot.queued_executor_messages(Aiur.Project.whereis(Aiur.Orchestrator), 5_000) end)
  end

  defp text(text) when is_binary(text) and byte_size(text) <= @maximum_text_bytes do
    if String.trim(text) != "" and String.valid?(text), do: {:ok, text}, else: {:error, :invalid_text}
  end

  defp text(_text), do: {:error, :invalid_text}

  defp request_id(id) when is_binary(id) and byte_size(id) in 1..@maximum_request_id_bytes, do: {:ok, id}
  defp request_id(_id), do: {:error, :invalid_request_id}

  defp integer(nil, default, _min, _max), do: {:ok, default}

  defp integer(value, _default, min, max) when is_binary(value) do
    case Integer.parse(value) do
      {n, ""} when n >= min and (is_nil(max) or n <= max) -> {:ok, n}
      _ -> {:error, :invalid}
    end
  end

  defp integer(_value, _default, _min, _max), do: {:error, :invalid}

  # A host grant sees the same redacted bodies as a paired device.
  defp principal(%{assigns: %{executor_thread_grant: %{subject: subject}}}), do: {:device, "thread-grant:" <> subject}
  defp principal(%{assigns: %{device_id: id}}) when is_binary(id), do: {:device, id}
  defp principal(_conn), do: {:operator, :basic_auth}

  defp no_store(conn, _opts), do: put_resp_header(conn, "cache-control", "no-store")

  defp error(conn, status, code, message), do: conn |> put_status(status) |> json(%{error: %{code: code, message: message}})
end
