defmodule AiurWeb.TicketDetailApiControllerTest do
  use ExUnit.Case, async: true

  import Plug.Test

  alias AiurWeb.TicketDetailApiController

  test "ticket grant outside its ticket set returns not found before provider reads" do
    conn = conn(:get, "/api/v1/tickets/644/detail") |> Plug.Conn.assign(:ticket_detail_grant, %{scope: %{"tickets" => ["645"]}})
    response = TicketDetailApiController.show(conn, %{"identifier" => "644"})
    assert response.status == 404
    assert Jason.decode!(response.resp_body)["error"]["code"] == "ticket_not_found"
  end

  test "media requests with an invalid signature return forbidden" do
    conn = conn(:get, "/api/v1/tickets/644/media/anything") |> Map.put(:private, %{command_scope_secret: String.duplicate("s", 64)})
    response = TicketDetailApiController.media(conn, %{"identifier" => "644", "media_id" => "anything", "exp" => "9999999999", "sig" => "invalid"})
    assert response.status == 403
    assert Jason.decode!(response.resp_body)["error"]["code"] == "media_signature_invalid"
  end

  test "grant endpoint mints the requested explicit ticket scope" do
    secret = String.duplicate("s", 64)
    conn = conn(:post, "/api/v1/tickets/grants") |> Map.put(:private, %{command_scope_secret: secret})
    response = TicketDetailApiController.mint_grant(conn, %{"subject" => "host-user", "scope" => %{"tickets" => ["644"]}, "ttl_s" => 300})
    body = Jason.decode!(response.resp_body)
    assert response.status == 201
    assert {:ok, %{subject: "host-user", scope: %{"tickets" => ["644"]}}} = Aiur.TicketDetailGrant.verify(body["token"], secret: secret)
  end
end
