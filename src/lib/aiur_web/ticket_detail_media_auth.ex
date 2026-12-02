defmodule AiurWeb.TicketDetailMediaAuth do
  @moduledoc "Signed ticket-detail media URLs: a bad or expired signature is 403."
  @behaviour Plug

  import Plug.Conn

  @impl true
  def init(opts), do: opts

  @impl true
  def call(%Plug.Conn{params: %{"identifier" => identifier, "media_id" => media_id, "exp" => exp, "sig" => sig}} = conn, _opts) do
    now = conn.private[:ticket_detail_now] || DateTime.utc_now()

    with {:ok, secret} <- AiurWeb.CommandsScopeAuth.signing_secret(conn),
         request = %{action: "verify_media", identifier: identifier, media_id: media_id, exp: exp, sig: sig, secret: secret, now: DateTime.to_unix(now)},
         {:ok, %{"claim" => claim}} when is_map(claim) <- Aiur.TicketDetail.Node.call(request) do
      assign(conn, :ticket_media_claim, claim)
    else
      _invalid -> forbidden(conn)
    end
  end

  def call(conn, _opts), do: forbidden(conn)

  defp forbidden(conn) do
    conn
    |> put_resp_content_type("application/json")
    |> send_resp(403, Jason.encode!(%{error: %{code: "media_signature_invalid", message: "Media URL is invalid or expired"}}))
    |> halt()
  end
end
