defmodule AiurWeb.TicketDetailAuth do
  @moduledoc false
  @behaviour Plug
  import Plug.Conn

  @impl true
  def init(opts), do: opts

  @impl true
  def call(conn, _opts) do
    case bearer(conn) do
      "tdg1." <> _rest = token -> authenticate_grant(conn, token)
      _other -> AiurWeb.ClientTokenAuth.call(conn, [])
    end
  end

  defp authenticate_grant(conn, token) do
    case AiurWeb.CommandsScopeAuth.signing_secret(conn) do
      {:ok, secret} ->
        case Aiur.TicketDetailGrant.verify(token, secret: secret, now: conn.private[:ticket_detail_now] || DateTime.utc_now()) do
          {:ok, grant} -> assign(conn, :ticket_detail_grant, grant)
          {:error, _reason} -> unauthorized(conn, "ticket_detail_grant_invalid")
        end

      :error ->
        unauthorized(conn, "ticket_detail_grant_unavailable")
    end
  end

  defp bearer(conn) do
    case get_req_header(conn, "authorization") do
      [header] -> parse_bearer(header)
      _other -> nil
    end
  end

  defp parse_bearer(header) do
    case String.split(header, ~r/\s+/, parts: 2, trim: true) do
      [scheme, token] when token != "" -> if(String.downcase(scheme) == "bearer", do: token)
      _malformed -> nil
    end
  end

  defp unauthorized(conn, code) do
    conn
    |> put_resp_content_type("application/json")
    |> send_resp(401, Jason.encode!(%{error: %{code: code, message: "A valid ticket detail grant is required"}}))
    |> halt()
  end
end
