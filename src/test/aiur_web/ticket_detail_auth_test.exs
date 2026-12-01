defmodule AiurWeb.TicketDetailAuthTest do
  use ExUnit.Case, async: true

  import Plug.Conn
  import Plug.Test

  alias Aiur.TicketDetailGrant
  alias AiurWeb.TicketDetailAuth

  @secret String.duplicate("s", 64)

  test "valid detail grant is assigned as its verified scope" do
    {:ok, %{token: token}} = TicketDetailGrant.mint("host", %{"tickets" => ["644"]}, secret: @secret)
    conn = conn(:get, "/api/v1/tickets/644/detail") |> Map.put(:private, %{command_scope_secret: @secret}) |> put_req_header("authorization", "Bearer " <> token)
    authenticated = TicketDetailAuth.call(conn, [])
    refute authenticated.halted
    assert authenticated.assigns.ticket_detail_grant.scope == %{"tickets" => ["644"]}
  end

  test "expired detail grant returns unauthorized" do
    now = DateTime.add(DateTime.utc_now(), -2, :second)
    {:ok, %{token: token}} = TicketDetailGrant.mint("host", %{"tickets" => ["644"]}, secret: @secret, now: now, ttl_s: 1)
    conn = conn(:get, "/api/v1/tickets/644/detail") |> Map.put(:private, %{command_scope_secret: @secret}) |> put_req_header("authorization", "Bearer " <> token)
    assert TicketDetailAuth.call(conn, []).status == 401
  end

  test "bearer scheme matching is case insensitive" do
    {:ok, %{token: token}} = TicketDetailGrant.mint("host", %{"tickets" => ["644"]}, secret: @secret)
    conn = conn(:get, "/api/v1/tickets/644/detail") |> Map.put(:private, %{command_scope_secret: @secret}) |> put_req_header("authorization", "bearer " <> token)
    refute TicketDetailAuth.call(conn, []).halted
  end
end
