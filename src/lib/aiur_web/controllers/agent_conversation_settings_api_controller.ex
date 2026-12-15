defmodule AiurWeb.AgentConversationSettingsApiController do
  @moduledoc "Owner and scoped-grant access to the next turn's settings."
  use Phoenix.Controller, formats: [:json]

  alias AiurWeb.{AgentConversationSettings, ConversationSettingsAuth, EndpointConfig}

  plug(AiurWeb.ProjectScope, :required)
  plug(:no_store)

  @spec show(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def show(conn, %{"conversation_id" => id}) do
    with {:ok, receipt} <- AgentConversationSettings.lookup(id, opts()),
         :ok <- AgentConversationSettings.authorize(conn, id, receipt),
         {:ok, settings} <- Aiur.ModelCatalog.with_effort_limit(fn -> AgentConversationSettings.read(receipt, opts()) end, request: true) do
      json(conn, settings)
    else
      {:error, reason} -> error(conn, reason)
    end
  end

  @spec update(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def update(conn, %{"conversation_id" => id} = params) do
    with {:ok, receipt} <- AgentConversationSettings.lookup(id, opts()),
         :ok <- AgentConversationSettings.authorize(conn, id, receipt),
         {:ok, effort} <- Map.fetch(params, "effort"),
         :ok <- write(receipt, effort) do
      send_resp(conn, 204, "")
    else
      :error -> error(conn, :invalid_effort)
      {:error, reason} -> error(conn, reason)
    end
  end

  defp write(receipt, nil), do: AgentConversationSettings.write(receipt, nil, opts())
  defp write(receipt, effort), do: Aiur.ModelCatalog.with_effort_limit(fn -> AgentConversationSettings.write(receipt, effort, opts()) end, request: true)

  @spec grant(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def grant(conn, %{"conversation_id" => id}) do
    with {:ok, _receipt} <- AgentConversationSettings.lookup(id, opts()),
         {:ok, token} <- ConversationSettingsAuth.mint(conn, id) do
      conn |> put_status(201) |> json(%{token: token, expires_in: ConversationSettingsAuth.max_age()})
    else
      {:error, reason} -> error(conn, reason)
    end
  end

  defp opts, do: EndpointConfig.get(:conversation_settings_opts, [])
  defp no_store(conn, _opts), do: put_resp_header(conn, "cache-control", "no-store")

  defp error(conn, reason) do
    {status, code, message} =
      case reason do
        :not_found -> {404, "conversation_not_found", "Conversation not found"}
        :invalid_effort -> {422, "invalid_effort", "Effort is not supported by the selected backend and model"}
        :route_changed -> {409, "route_changed", "The saved effort no longer matches the selected route; clear or replace it"}
        :invalid_routed_effort -> {409, "invalid_routed_effort", "The configured effort is not supported by the selected model"}
        _ -> {503, "conversation_settings_unavailable", "Conversation settings are unavailable"}
      end

    conn |> put_status(status) |> json(%{error: %{code: code, message: message}})
  end
end
