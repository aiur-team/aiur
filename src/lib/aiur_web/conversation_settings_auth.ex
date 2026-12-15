defmodule AiurWeb.ConversationSettingsAuth do
  @moduledoc "Authenticates a client credential or a grant limited to one conversation."
  @behaviour Plug
  import Plug.Conn

  @salt "agent-conversation-settings-v1"
  @prefix "acs1."
  @max_age 86_400

  @impl true
  def init(opts), do: opts

  @doc false
  @spec max_age() :: pos_integer()
  def max_age, do: @max_age

  @impl true
  def call(conn, opts) do
    case bearer(conn) do
      @prefix <> token -> verify(conn, token)
      _ -> AiurWeb.ClientTokenAuth.call(conn, AiurWeb.ClientTokenAuth.init(opts))
    end
  end

  @doc "Issue a short-lived bearer grant bound to the selected project and conversation."
  @spec mint(Plug.Conn.t(), String.t()) :: {:ok, String.t()} | {:error, term()}
  def mint(conn, id) do
    with {:ok, project} <- project(),
         {:ok, issuer} <- issuer() do
      {:ok, @prefix <> Phoenix.Token.sign(conn, @salt, %{"id" => id, "project" => project, "issuer" => issuer})}
    end
  end

  defp verify(conn, token) do
    with {:ok, project} <- project(),
         {:ok, issuer} <- issuer(),
         {:ok, %{"id" => id, "project" => grant_project, "issuer" => ^issuer}} <- Phoenix.Token.verify(conn, @salt, token, max_age: @max_age) do
      if id == conn.path_params["conversation_id"] and project == grant_project,
        do: assign(conn, :conversation_settings_grant, id),
        else: deny(conn, 404)
    else
      _ -> deny(conn, 401)
    end
  end

  defp project do
    with {:ok, root} <- Aiur.Project.state_dir(), do: {:ok, :crypto.hash(:sha256, root) |> Base.encode16(case: :lower)}
  end

  defp issuer do
    with {:ok, token} <- Aiur.Commands.classify_supervisor_token(System.get_env("AIUR_SUPERVISOR_TOKEN")),
         secret when is_binary(secret) and byte_size(secret) >= 32 <- AiurWeb.EndpointConfig.get(:secret_key_base) do
      {:ok, :crypto.mac(:hmac, :sha256, secret, "conversation-settings-issuer:" <> token) |> Base.encode16(case: :lower)}
    else
      _ -> {:error, :unconfigured}
    end
  end

  defp bearer(conn) do
    with [header] <- get_req_header(conn, "authorization"), [scheme, token] <- String.split(header, ~r/\s+/, parts: 2, trim: true), "bearer" <- String.downcase(scheme), do: token
  end

  defp deny(conn, status) do
    code = if status == 404, do: "conversation_not_found", else: "unauthorized"
    conn |> put_resp_content_type("application/json") |> send_resp(status, Jason.encode!(%{error: %{code: code}})) |> halt()
  end
end
