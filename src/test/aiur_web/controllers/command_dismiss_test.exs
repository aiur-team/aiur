defmodule AiurWeb.CommandDismissTest do
  use ExUnit.Case, async: false

  import Plug.Conn
  import Plug.Test

  alias Aiur.Commands.Scope
  alias Aiur.DecisionStore
  alias Aiur.Project
  alias Aiur.TestSupport.EndpointStubs
  alias Aiur.TrackerIdentity
  alias AiurWeb.{CommandsApiController, Router}

  @secret String.duplicate("s", 64)
  @payload %{"source_id" => "dismiss-review", "question" => "Review this build?", "blocking" => false}
  @ticket %{identifier: "42", title: "Ticket 42", url: "https://example.test/issues/42"}
  @source %{agent_id: "worker", session_id: "session", event_id: nil}

  defmodule WorkerMessages do
    use GenServer

    def start_link(owner), do: GenServer.start_link(__MODULE__, owner)

    @impl true
    def init(owner), do: {:ok, owner}

    @impl true
    def handle_call({:send_operator_message, ticket, payload}, _from, owner) do
      send(owner, {:worker_message, ticket, payload})
      {:reply, {:ok, 1}, owner}
    end
  end

  setup_all do: :ok = Aiur.TestSupport.ensure_runtime_children_running()

  setup do
    dir = Aiur.TestSupport.tmp_root!("command-dismiss-api")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(dir) end)
    EndpointStubs.put(dashboard_writable: true)
    %{dir: dir, store: start_store!(dir), token: grant!(["42"]), orchestrator: start_supervised!({WorkerMessages, self()})}
  end

  test "a scoped dismissal survives restart, appears in history and stays dismissed on an unchanged re-raise", ctx do
    assert {:ok, %{decision: decision}} = request(ctx.store)
    id = decision.decision_id
    path = "/api/v1/commands/#{id}/dismiss"
    payload = %{"expected_version" => decision.version, "idempotency_key" => "dismiss-1", "actor" => "spoofed"}

    assert {200, %{"commands" => [%{"decision_id" => ^id}]}} = call(ctx, :get, "/api/v1/commands?lifecycle=open")
    assert {200, %{"command" => %{"decision_id" => ^id, "reason" => "dismissed", "answer" => nil}} = response} = call(ctx, :post, path, payload)
    assert_receive {:worker_message, "42", %{kind: :text, body: message}}, 500
    assert message =~ "dismissed by the operator"
    :ok = GenServer.stop(ctx.store)
    ctx = %{ctx | store: start_store!(ctx.dir)}

    assert {200, ^response} = call(ctx, :post, path, payload)
    refute_received {:worker_message, _, _}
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
    assert {409, _body} = call(%{ctx | token: grant!(["42"], "player-8")}, :post, path, payload)
    assert {409, _body} = call(ctx, :post, path, %{payload | "expected_version" => decision.version + 1})

    revised = Map.merge(@payload, %{"question" => "Review the new build?", "version" => decision.version + 1})
    assert {:ok, %{decision: %{decision_status: :open} = reopened}} = request(ctx.store, revised)
    assert {409, _body} = call(ctx, :post, path, %{payload | "expected_version" => reopened.version})
    assert {:ok, %{decision_status: :open}} = DecisionStore.get(id, ctx.store)
  end

  test "a project grant can dismiss only its repository's Command", ctx do
    project = project("repo-a")
    foreign_project = project("repo-b")
    assert {:ok, _} = Project.Registry.register_root(project)
    assert {:ok, _} = Project.Registry.register_root(foreign_project)
    decision = request_for_project(ctx.store, "repo-a", "Is the build ready?")
    foreign = request_for_project(ctx.store, "repo-b", "Approve the new artwork?")
    path = "/api/v1/commands/#{decision.decision_id}/dismiss"
    foreign_path = "/api/v1/commands/#{foreign.decision_id}/dismiss"
    payload = %{"expected_version" => 1, "idempotency_key" => "dismiss-1"}
    bound = %{ctx | token: mint_project_grant!(project)}

    Project.Context.with_project(foreign_project, fn -> assert {404, _} = call(bound, :post, path, payload) end)

    Project.Context.with_project(project, fn ->
      assert {404, _} = call(ctx, :post, path, payload)
      assert {404, _} = call(bound, :post, foreign_path, payload)
      assert {200, _} = call(bound, :post, path, payload)
    end)

    assert {:ok, %{decision_status: :open}} = DecisionStore.get(foreign.decision_id, ctx.store)
  end

  defp project(repo), do: Project.from_machine_entry(%{repo: "owner/#{repo}", config: "/unused/config"}, "/unused/state")

  defp request_for_project(store, repo, question) do
    payload = Map.merge(@payload, %{"source_id" => repo, "question" => question, "tags" => ["group:review"]})
    assert {:ok, %{status: :accepted, decision: decision}} = DecisionStore.request(payload, [ticket: ticket_for_project(repo), source: @source], store)
    decision
  end

  defp ticket_for_project(repo) do
    repository = {"owner", repo}
    assert {:ok, identity} = TrackerIdentity.from_github(%{"node_id" => repo, "number" => 42}, repository, repository)
    Map.put(@ticket, :tracker_identity, identity)
  end

  defp mint_project_grant!(project) do
    Project.Context.with_project(project, fn ->
      response =
        :post
        |> conn("/api/v1/commands/scope")
        |> put_private(:command_scope_secret, @secret)
        |> CommandsApiController.mint_scope(%{"principal" => "player-7", "tickets" => ["42"]})

      assert response.status == 201
      Jason.decode!(response.resp_body)["token"]
    end)
  end

  defp grant!(tickets, principal \\ "player-7") do
    assert {:ok, %{token: token}} = Scope.mint(principal, tickets, secret: @secret)
    token
  end

  defp start_store!(dir), do: start_supervised!(Supervisor.child_spec({DecisionStore, [name: nil, state_dir: dir]}, id: make_ref(), restart: :temporary))

  defp request(store, payload \\ @payload), do: DecisionStore.request(payload, [ticket: ticket_for_project("test-repo"), source: @source], store)

  defp call(ctx, method, path, body \\ %{}) do
    conn =
      method
      |> conn(path, body)
      |> put_private(:command_scope_secret, @secret)
      |> put_private(:command_store, ctx.store)
      |> put_private(:host_api_opts, orchestrator: ctx.orchestrator)
      |> fetch_query_params()

    conn = if ctx.token, do: put_req_header(conn, "authorization", "Bearer #{ctx.token}"), else: conn
    response = Router.call(conn, Router.init([]))
    {response.status, Jason.decode!(response.resp_body)}
  end
end
