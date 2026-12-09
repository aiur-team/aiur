defmodule AiurWeb.HeldAgentConversationsApiController do
  @moduledoc "Authenticated lifecycle and message endpoints for private host conversations."
  use Phoenix.Controller, formats: [:json]

  alias AiurWeb.{EndpointConfig, HeldAgentConversations, ObservabilityApiController}

  plug(AiurWeb.ProjectScope, :required)

  @spec create(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def create(conn, params) do
    case authenticated(conn, fn -> HeldAgentConversations.start(params, opts()) end) do
      {:ok, started} -> conn |> put_status(201) |> respond(started)
      {:error, reason} -> error(conn, reason)
    end
  end

  @spec show(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def show(conn, %{"conversation_id" => id}) do
    result(conn, authenticated(conn, fn -> HeldAgentConversations.status(id, opts()) end))
  end

  @spec release(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def release(conn, %{"conversation_id" => id}) do
    result(conn, authenticated(conn, fn -> HeldAgentConversations.release(id, opts()) end))
  end

  @spec message(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def message(conn, %{"conversation_id" => id} = params) do
    case authenticated(conn, fn -> HeldAgentConversations.message_status(id, opts()) end) do
      {:ok, %{ticket: ticket}} ->
        params = params |> Map.take(~w(text message message_id delivery)) |> Map.put("issue_identifier", ticket)
        ObservabilityApiController.send_message(conn, params)

      {:error, reason} ->
        error(conn, reason)
    end
  end

  defp authenticated(%{assigns: %{token_name: name}}, callback) when is_binary(name), do: callback.()
  defp authenticated(_conn, _callback), do: {:error, :unauthorized}

  defp opts, do: EndpointConfig.get(:held_agent_conversation_opts) || []

  defp result(conn, {:ok, payload}), do: respond(conn, payload)
  defp result(conn, {:error, reason}), do: error(conn, reason)

  defp respond(conn, payload), do: conn |> put_resp_header("cache-control", "no-store") |> json(payload)

  defp error(conn, :unauthorized), do: error(conn, 401, "unauthorized", "A client bearer token is required")
  defp error(conn, :not_found), do: error(conn, 404, "conversation_not_found", "Private conversation not found")
  defp error(conn, :expired), do: error(conn, 410, "conversation_expired", "The hold expired before release")
  defp error(conn, :spend_cap_required), do: error(conn, 409, "spend_cap_required", "Set the conversation's spend cap before release")
  defp error(conn, :spend_cap_exhausted), do: error(conn, 409, "spend_cap_exhausted", "The conversation's spend cap is exhausted")
  defp error(conn, :spend_cap_settled), do: error(conn, 409, "spend_cap_settled", "The conversation's spend cap is settled; set a cap under a new reservation_id first")
  defp error(conn, :invalid_private_context_ref), do: error(conn, 422, "invalid_private_context_ref", "Use an opaque id of 1-128 letters, digits, . _ : or -")
  defp error(conn, _reason), do: error(conn, 503, "conversation_unavailable", "Private conversation state or tracker is unavailable")

  defp error(conn, status, code, message), do: conn |> put_status(status) |> respond(%{error: %{code: code, message: message}})
end
