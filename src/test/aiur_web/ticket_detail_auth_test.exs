defmodule AiurWeb.TicketDetailAuthTest do
  use ExUnit.Case, async: true

  import Plug.Conn
  import Plug.Test

  alias Aiur.TicketDetail.Node
  alias AiurWeb.TicketDetailAuth

  @secret String.duplicate("s", 64)

  defp grant(scope, now, ttl \\ 900) do
    {:ok, %{"token" => token}} = Node.call(%{action: "mint_grant", subject: "host", scope: scope, ttl_s: ttl, secret: @secret, now: DateTime.to_unix(now)})
    token
  end

  defp request(token, ticket, scheme \\ "Bearer", now \\ DateTime.utc_now()) do
    conn(:get, "/api/v1/tickets/#{ticket}/detail")
    |> Map.put(:path_params, %{"identifier" => ticket})
    |> Map.put(:private, %{command_scope_secret: @secret, ticket_detail_now: now})
    |> put_req_header("authorization", "#{scheme} #{token}")
    |> TicketDetailAuth.call([])
  end

  test "a grant reads a ticket in its scope" do
    authenticated = request(grant(%{"tickets" => ["644"]}, DateTime.utc_now()), "644")
    refute authenticated.halted
    assert authenticated.assigns.ticket_detail_grant["scope"] == %{"tickets" => ["644"]}
  end

  test "a grant cannot read a ticket outside its scope" do
    denied = request(grant(%{"tickets" => ["644"]}, DateTime.utc_now()), "645")
    assert {denied.status, Jason.decode!(denied.resp_body)["error"]["code"]} == {404, "ticket_not_found"}
  end

  test "an expired grant returns unauthorized" do
    token = grant(%{"tickets" => ["644"]}, DateTime.add(DateTime.utc_now(), -120, :second), 60)
    assert request(token, "644").status == 401
  end

  test "a grant signed with another secret returns unauthorized" do
    {:ok, %{"token" => token}} = Node.call(%{action: "mint_grant", subject: "host", scope: %{"tickets" => ["644"]}, secret: String.duplicate("x", 64), now: DateTime.to_unix(DateTime.utc_now())})
    assert request(token, "644").status == 401
  end

  test "bearer scheme matching is case insensitive" do
    refute request(grant(%{"tickets" => ["644"]}, DateTime.utc_now()), "644", "bearer").halted
  end
end
