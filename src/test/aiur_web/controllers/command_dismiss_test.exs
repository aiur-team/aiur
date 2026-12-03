defmodule AiurWeb.CommandDismissTest do
  use ExUnit.Case, async: false

  import Plug.Conn
  import Plug.Test

  alias Aiur.Commands.Scope
  alias Aiur.DecisionStore
  alias Aiur.TestSupport.EndpointStubs
  alias AiurWeb.Router

  @secret String.duplicate("s", 64)
  @payload %{"source_id" => "dismiss-review", "question" => "Review this build?", "blocking" => false}
  @ticket %{identifier: "42", title: "Ticket 42", url: "https://example.test/issues/42"}
  @source %{agent_id: "worker", session_id: "session", event_id: nil}

  setup_all do: :ok = Aiur.TestSupport.ensure_runtime_children_running()

  setup do
    dir = Aiur.TestSupport.tmp_root!("command-dismiss-api")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)
    EndpointStubs.put(dashboard_writable: true)
    %{dir: dir, store: start_store!(dir), token: grant!(["42"])}
  end

  test "a scoped dismissal survives restart, appears in history and stays dismissed on an unchanged re-raise", ctx do
    assert {:ok, %{decision: decision}} = request(ctx.store)
    id = decision.decision_id
    path = "/api/v1/commands/#{id}/dismiss"
    payload = %{"expected_version" => decision.version, "idempotency_key" => "dismiss-1", "actor" => "spoofed"}

    assert {200, %{"commands" => [%{"decision_id" => ^id}]}} = call(ctx, :get, "/api/v1/commands?lifecycle=open")
    assert {200, %{"command" => %{"decision_id" => ^id, "reason" => "dismissed", "answer" => nil}} = response} = call(ctx, :post, path, payload)
    :ok = GenServer.stop(ctx.store)
    ctx = %{ctx | store: start_store!(ctx.dir)}

    assert {200, ^response} = call(ctx, :post, path, payload)
    assert {:ok, %{status: :duplicate, decision: %{decision_status: :dismissed}}} = request(ctx.store)
    assert {200, %{"commands" => []}} = call(ctx, :get, "/api/v1/commands?lifecycle=open")
    assert {200, %{"commands" => [%{"decision_id" => ^id, "reason" => "dismissed", "answer" => nil}]}} = call(ctx, :get, "/api/v1/commands?lifecycle=history")

    assert {:ok, events} = DecisionStore.audit_history(id, ctx.store)
    assert [%{data: %{actor: %{kind: :operator, id: "player-7", source: :host_api}}}] = Enum.filter(events, &(&1.type == :decision_dismissed))
    refute Enum.any?(events, &(&1.type == :answer_recorded))
  end

  test "dismiss enforces scoped authentication, writability and the request version", ctx do
    assert {:ok, %{decision: decision}} = request(ctx.store)
    id = decision.decision_id
    path = "/api/v1/commands/#{id}/dismiss"
    payload = %{"expected_version" => decision.version, "idempotency_key" => "dismiss-1"}

    assert {401, _body} = call(%{ctx | token: nil}, :post, path, payload)
    assert {404, %{"error" => %{"code" => "command_not_found"}}} = call(%{ctx | token: grant!(["43"])}, :post, path, payload)
    assert {405, _body} = call(ctx, :get, path)
    EndpointStubs.put(dashboard_writable: false)
    assert {403, _body} = call(ctx, :post, path, payload)
    EndpointStubs.put(dashboard_writable: true)
    assert {422, %{"error" => %{"code" => "invalid_request"}}} = call(ctx, :post, path, Map.delete(payload, "idempotency_key"))
    assert {409, %{"error" => %{"code" => "command_conflict"}}} = call(ctx, :post, path, %{payload | "expected_version" => decision.version + 1})
    assert {:ok, %{decision_status: :open, answer: nil}} = DecisionStore.get(id, ctx.store)

    assert {200, _body} = call(ctx, :post, path, payload)
    assert {409, _body} = call(ctx, :post, path, %{payload | "idempotency_key" => "different"})
    assert {409, _body} = call(ctx, :post, path, %{payload | "expected_version" => decision.version + 1})
  end

  defp grant!(tickets) do
    assert {:ok, %{token: token}} = Scope.mint("player-7", tickets, secret: @secret)
    token
  end

  defp start_store!(dir), do: start_supervised!(Supervisor.child_spec({DecisionStore, [name: nil, state_dir: dir]}, id: make_ref(), restart: :temporary))

  defp request(store), do: DecisionStore.request(@payload, [ticket: @ticket, source: @source], store)

  defp call(ctx, method, path, body \\ %{}) do
    conn =
      method
      |> conn(path, body)
      |> put_private(:command_scope_secret, @secret)
      |> put_private(:command_store, ctx.store)
      |> fetch_query_params()

    conn = if ctx.token, do: put_req_header(conn, "authorization", "Bearer #{ctx.token}"), else: conn
    response = Router.call(conn, Router.init([]))
    {response.status, Jason.decode!(response.resp_body)}
  end
end
