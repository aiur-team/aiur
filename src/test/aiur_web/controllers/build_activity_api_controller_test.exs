defmodule AiurWeb.BuildActivityApiControllerTest do
  use ExUnit.Case, async: true

  import Plug.Conn
  import Plug.Test

  alias Aiur.Commands.Scope, as: CommandScope
  alias AiurWeb.BuildActivity.Scope
  alias AiurWeb.Router

  @secret String.duplicate("test-scope-secret-", 3)
  @prefix "/api/v1/build-activity"

  test "rejects uncredentialed and wrong-purpose reads before the projection is loaded" do
    reader = fn -> flunk("unauthenticated request read the board") end
    assert request("/snapshot", nil, reader).status == 401

    {:ok, %{token: commands}} = CommandScope.mint("creator", ["1", "2"], secret: @secret)
    assert request("/snapshot", commands, reader).status == 401

    activity = token()
    command_conn = conn(:get, "/api/v1/commands") |> auth(activity) |> Router.call(Router.init([]))
    assert command_conn.status == 401
  end

  test "pages authorized history and refuses a cursor from another scope or query" do
    first = request("/snapshot?limit=1", token(), board())
    assert first.status == 200
    assert get_resp_header(first, "cache-control") == ["no-store"]
    body = Jason.decode!(first.resp_body)
    assert body["contract_version"] == 1
    assert [%{"id" => "2"}] = body["sections"]["hist"]
    assert [%{"key" => "public"}] = body["lanes"]
    refute first.resp_body =~ "Private queue title"
    assert %{"next_cursor" => cursor, "total" => 2} = body["history"]

    path = "/history?" <> URI.encode_query(cursor: cursor, limit: 1)
    page = request(path, token(), board())
    assert page.status == 200
    assert %{"rows" => [%{"id" => "1"}], "history" => %{"next_cursor" => nil}} = Jason.decode!(page.resp_body)
    assert request(path, token("different-reader"), board()).status == 422
    assert request("/history?" <> URI.encode_query(cursor: cursor, limit: 2), token(), board()).status == 422
  end

  test "requires resync after an allowed history row changes, but a hidden change leaves the cursor valid" do
    first = request("/snapshot?limit=1", token(), board()) |> then(&Jason.decode!(&1.resp_body))
    path = "/history?" <> URI.encode_query(cursor: first["history"]["next_cursor"], limit: 1)
    changed = board() |> update_in([:hist, Access.at(0), :title], fn _ -> "Changed authorized title" end)
    hidden = board() |> update_in([:sections, :plan, Access.at(0), :title], fn _ -> "Different private title" end)

    assert request(path, token(), hidden).status == 200
    result = request(path, token(), changed)
    assert result.status == 409
    assert %{"error" => %{"code" => "resync_required"}} = Jason.decode!(result.resp_body)
  end

  test "the same ticket number cannot be read from another repository with the grant" do
    other = put_in(board()[:repo], %{url: "https://github.com/org/south/"})
    response = request("/snapshot", token(), other)
    assert response.status == 404
    refute response.resp_body =~ "Work 1"
  end

  test "selects granted graph members with exact planning identity and derives graph metadata again" do
    input = graph()

    read = fn options ->
      assert options[:root] == "1"
      {:ok, input}
    end

    result = graph_request("1", read)
    assert result.status == 200
    doc = Jason.decode!(result.resp_body)
    assert [%{"id" => "tracked"}, %{"id" => "PHASE"}] = doc["tickets"]
    assert get_in(Enum.at(doc["tickets"], 1), ["activity_identity", "id"]) == "pack:road/PHASE"
    assert [%{"from" => "PHASE", "to" => "tracked"}] = doc["edges"]
    assert [%{"key" => "public"}] = doc["features"]
    assert [%{"tickets" => ["tracked"]}, %{"tickets" => ["PHASE"]}] = doc["waves"]
    assert doc["progress"]["total"] == 2
    refute result.resp_body =~ "Private"
    refute result.resp_body =~ "wrong repository"

    denied = graph_request("99", fn _options -> flunk("ungranted root loaded the graph") end)
    assert denied.status == 404
  end

  test "ambiguous canonical node IDs cannot attach a denied repository's relationships to a granted issue" do
    source = graph()
    duplicate = %{"id" => "tracked", "number" => 1, "url" => "https://github.com/org/south/issues/1", "title" => "Private duplicate"}
    updated = Map.update!(source, "tickets", &(&1 ++ [duplicate]))
    result = graph_request("1", fn _options -> {:ok, updated} end)

    assert result.status == 200
    assert %{"tickets" => [%{"id" => "PHASE"}], "edges" => []} = Jason.decode!(result.resp_body)
    refute result.resp_body =~ "Private duplicate"
  end

  defp token(principal \\ "creator") do
    {:ok, %{"token" => token}} =
      conn(:post, @prefix <> "/grants")
      |> put_private(:command_scope_secret, @secret)
      |> Scope.mint(%{"principal" => principal, "repository" => "Org/North", "members" => ["1", "2", "pack:road/PHASE"]})

    token
  end

  defp request(path, token, source) do
    read = if is_function(source, 0), do: source, else: fn -> {:ok, source} end

    conn(:get, @prefix <> path)
    |> fetch_query_params()
    |> auth(token)
    |> put_private(:build_activity_opts, read_board: read)
    |> Router.call(Router.init([]))
  end

  defp auth(conn, nil), do: conn

  defp auth(conn, token) do
    conn |> put_req_header("authorization", "Bearer " <> token) |> put_private(:command_scope_secret, @secret)
  end

  defp graph_request(root, read) do
    conn(:get, @prefix <> "/build-order?root=" <> root)
    |> fetch_query_params()
    |> auth(token())
    |> put_private(:build_activity_opts, read_build_order: read)
    |> Router.call(Router.init([]))
  end

  defp graph do
    %{
      "contract" => "aiur.build_order",
      "contract_version" => 1,
      "build_order_id" => "org/north:road",
      "repository" => "org/north",
      "tickets" => [
        %{"id" => "tracked", "number" => 1, "url" => "https://github.com/org/North/issues/1", "feature" => "public", "status" => "done"},
        %{"id" => "PHASE", "number" => nil, "provenance" => "planned", "feature" => "public", "status" => "planned"},
        %{"id" => "phase", "number" => nil, "provenance" => "planned", "feature" => "Private", "status" => "planned"},
        %{"id" => "external", "number" => 2, "url" => "https://github.com/org/south/issues/2", "title" => "wrong repository"}
      ],
      "edges" => [
        %{"from" => "PHASE", "to" => "tracked", "kind" => "depends_on"},
        %{"from" => "tracked", "to" => "phase", "kind" => "depends_on"}
      ],
      "gates" => [],
      "features" => [%{"key" => "public"}, %{"key" => "Private"}],
      "epics" => [],
      "lanes" => [],
      "sources" => %{"tracker" => %{"status" => "known", "reason" => "Private provider detail"}}
    }
  end

  defp board do
    %{
      repo: %{url: "https://github.com/org/north/"},
      now: 600,
      hist: [row("1", 100), row("2", 200)],
      sections: %{plan: [row("99", nil, %{title: "Private queue title", epic: "other"})], now: [], nq: []},
      history_meta: %{total: 2},
      features: %{},
      lanes: %{"public" => %{label: "Public lane"}, "other" => %{label: "Private lane"}}
    }
  end

  defp row(id, ending, extras \\ %{}) do
    Map.merge(%{id: id, num: String.to_integer(id), title: "Work " <> id, epic: "public", end: ending}, extras)
  end
end
