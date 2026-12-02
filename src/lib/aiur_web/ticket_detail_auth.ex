defmodule AiurWeb.TicketDetailAuth do
  @moduledoc """
  Ticket detail reads accept a dashboard session or client token, or a
  ticket-detail grant (`tdg1.`). A grant is checked against the ticket in the
  path by the TypeScript grant rules: expired or invalid is 401, out of scope
  is 404 so a grant cannot probe other tickets.
  """
  @behaviour Plug
  import Plug.Conn

  alias Aiur.BuildOrder.TicketDetail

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
    with {:ok, secret} <- AiurWeb.CommandsScopeAuth.signing_secret(conn),
         {:ok, grant} <- Aiur.TicketDetail.Node.call(verify_request(conn, token, secret)) do
      assign(conn, :ticket_detail_grant, grant)
    else
      {:error, :out_of_scope} -> deny(conn, 404, "ticket_not_found", "Ticket was not found")
      _invalid -> deny(conn, 401, "ticket_detail_grant_invalid", "A valid ticket detail grant is required")
    end
  end

  defp verify_request(conn, token, secret) do
    now = conn.private[:ticket_detail_now] || DateTime.utc_now()

    %{
      action: "verify_grant",
      token: token,
      secret: secret,
      now: DateTime.to_unix(now),
      identifier: conn.path_params["identifier"],
      repository: repository()
    }
  end

  defp repository do
    case TicketDetail.configured_repository([]) do
      {:ok, {owner, repo}} -> "#{owner}/#{repo}"
      _unconfigured -> ""
    end
  end

  defp bearer(conn) do
    with [header] <- get_req_header(conn, "authorization"),
         [scheme, token] <- String.split(header, ~r/\s+/, parts: 2, trim: true),
         "bearer" <- String.downcase(scheme) do
      token
    else
      _other -> nil
    end
  end

  defp deny(conn, status, code, message) do
    conn
    |> put_resp_content_type("application/json")
    |> send_resp(status, Jason.encode!(%{error: %{code: code, message: message}}))
    |> halt()
  end
end
