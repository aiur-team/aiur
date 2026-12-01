defmodule AiurWeb.TicketDetailMediaAuth do
  @moduledoc false
  @behaviour Plug

  import Plug.Conn

  @impl true
  def init(opts), do: opts

  @impl true
  def call(%Plug.Conn{params: %{"identifier" => identifier, "media_id" => media_id, "exp" => exp, "sig" => signature}} = conn, _opts) do
    case AiurWeb.CommandsScopeAuth.signing_secret(conn) do
      {:ok, secret} ->
        if Aiur.TicketDetailMedia.verify_url(identifier, media_id, exp, signature, secret: secret) == :ok do
          conn
        else
          forbidden(conn)
        end

      :error ->
        forbidden(conn)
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
