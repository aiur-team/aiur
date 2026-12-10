defmodule AiurWeb.TicketDetailApiController do
  @moduledoc """
  HTTP glue for the ticket detail API. Facts come from `Aiur.TicketDetail.Facts`;
  the projection, signing and grant rules run in `priv/ticket_detail` (TypeScript).
  Tests may set `conn.private[:ticket_detail_seams]` (`:facts`, `:workspace`,
  `:blob`, `:max_events`).
  """
  use Phoenix.Controller, formats: [:json]

  alias Aiur.TicketDetail.{Facts, MediaFile, Node}

  # Activity bursts are coalesced; a change reaches the stream within ~1 s.
  @debounce_ms 1_000
  @heartbeat_ms 15_000

  @spec show(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def show(conn, %{"identifier" => identifier} = params) do
    case detail(conn, identifier, params["timeline_limit"], params["cursor"]) do
      {:ok, payload, _identity} -> json(conn, payload)
      {:error, reason} -> failure(conn, reason)
    end
  end

  @spec stream(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def stream(conn, %{"identifier" => identifier}) do
    with {:ok, _payload, identity} <- detail(conn, identifier, nil, nil),
         :ok <- Facts.subscribe(identifier, identity),
         # Read again once subscribed, so a change between the first read and the subscription is not lost.
         {:ok, payload, _identity} <- detail(conn, identifier, nil, nil) do
      conn = conn |> put_resp_content_type("text/event-stream") |> put_resp_header("cache-control", "no-cache") |> put_resp_header("x-accel-buffering", "no")
      loop(Plug.Conn.send_chunked(conn, 200), identifier, payload["version"], max_events(conn))
    else
      {:error, reason} ->
        failure(conn, reason)
    end
  end

  @spec mint_grant(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def mint_grant(conn, params) do
    with {:ok, secret} <- AiurWeb.CommandsScopeAuth.signing_secret(conn),
         request = %{action: "mint_grant", subject: params["subject"], scope: params["scope"], ttl_s: Map.get(params, "ttl_s", 900), secret: secret, now: unix_now(conn)},
         {:ok, %{"token" => token, "expires_at" => exp}} <- Node.call(request) do
      conn |> put_status(201) |> json(%{"token" => token, "expires_at" => exp |> DateTime.from_unix!() |> DateTime.to_iso8601()})
    else
      _invalid -> failure(conn, :invalid_scope)
    end
  end

  @spec media(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def media(conn, %{"identifier" => identifier}), do: MediaFile.serve(conn, identifier, conn.assigns.ticket_media_claim, seams(conn))

  @spec method_not_allowed(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def method_not_allowed(conn, _params), do: conn |> put_resp_header("allow", "GET") |> failure(:method_not_allowed)

  defp detail(conn, identifier, limit, cursor) do
    gather = Keyword.get(seams(conn), :facts, &Facts.gather/1)

    with {:ok, secret} <- AiurWeb.CommandsScopeAuth.signing_secret(conn),
         {:ok, facts, identity} <- gather.(identifier),
         request = %{action: "project", facts: facts, secret: secret, now: unix_now(conn), timeline_limit: limit, cursor: cursor},
         {:ok, payload} <- Node.call(request) do
      {:ok, payload, identity}
    else
      :error -> {:error, :unavailable}
      error -> error
    end
  end

  defp loop(conn, _identifier, _version, 0), do: conn

  defp loop(conn, identifier, version, remaining) do
    loop(conn, identifier, version, remaining, System.monotonic_time(:millisecond) + @heartbeat_ms)
  end

  defp loop(conn, identifier, version, remaining, beat_at) do
    receive do
      message ->
        if Facts.relevant?(message, identifier) do
          flush(System.monotonic_time(:millisecond) + @debounce_ms)
          changed(conn, identifier, version, remaining)
        else
          loop(conn, identifier, version, remaining, beat_at)
        end
    after
      max(beat_at - System.monotonic_time(:millisecond), 0) ->
        case Plug.Conn.chunk(conn, ": keepalive\n\n") do
          {:ok, conn} -> loop(conn, identifier, version, remaining)
          _closed -> conn
        end
    end
  end

  defp changed(conn, identifier, version, remaining) do
    case detail(conn, identifier, nil, nil) do
      {:ok, %{"version" => next}, _identity} when next != version -> send_event(conn, identifier, next, remaining)
      _unchanged_or_unavailable -> loop(conn, identifier, version, remaining)
    end
  end

  defp send_event(conn, identifier, version, remaining) do
    case Plug.Conn.chunk(conn, "event: detail.changed\ndata: #{Jason.encode!(%{"version" => version})}\n\n") do
      {:ok, conn} -> loop(conn, identifier, version, if(remaining == :infinity, do: remaining, else: remaining - 1))
      _closed -> conn
    end
  end

  defp flush(deadline) do
    receive do
      _change -> flush(deadline)
    after
      max(deadline - System.monotonic_time(:millisecond), 0) -> :ok
    end
  end

  defp seams(conn), do: conn.private[:ticket_detail_seams] || []
  defp max_events(conn), do: Keyword.get(seams(conn), :max_events, :infinity)
  defp unix_now(conn), do: DateTime.to_unix(conn.private[:ticket_detail_now] || DateTime.utc_now())

  @failures %{
    invalid_identifier: {422, "invalid_identifier", "identifier must be a positive ticket number"},
    not_found: {404, "ticket_not_found", "Ticket was not found"},
    invalid_scope: {422, "invalid_scope", "Ticket detail grant request is invalid"},
    method_not_allowed: {422, "method_not_allowed", "method not allowed"}
  }

  defp failure(conn, reason) do
    {status, code, message} = Map.get(@failures, reason, {503, "ticket_detail_unavailable", "Ticket detail is unavailable"})
    conn |> put_status(status) |> json(%{error: %{code: code, message: message}})
  end
end
