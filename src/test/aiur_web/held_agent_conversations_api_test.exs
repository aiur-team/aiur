defmodule AiurWeb.HeldAgentConversationsApiTest do
  use ExUnit.Case, async: false

  import Plug.Conn
  import Plug.Test

  alias Aiur.GitHub.DispatchAuthorization.Decision
  alias Aiur.GitHub.Issues.Normalize
  alias Aiur.TestSupport.EndpointStubs

  defmodule MessageSink do
    use GenServer

    def start_link(owner), do: GenServer.start_link(__MODULE__, owner)
    def init(owner), do: {:ok, owner}

    def handle_call({:send_operator_message, ticket, payload}, _from, owner) do
      send(owner, {:worker_message, ticket, payload})
      {:reply, {:ok, 234}, owner}
    end
  end

  @start "/api/v1/agent-conversations/held"
  @now 1_000
  @ttl 15

  setup do
    Aiur.TestSupport.start_owned_endpoint!()
    dir = Aiur.TestSupport.tmp_root!("held-conversations")
    token_path = Path.join(dir, "tokens.json")
    previous = Application.get_env(:aiur, :client_tokens_path)
    Application.put_env(:aiur, :client_tokens_path, token_path)

    on_exit(fn ->
      if previous, do: Application.put_env(:aiur, :client_tokens_path, previous), else: Application.delete_env(:aiur, :client_tokens_path)
      Aiur.TestCleanup.rm_rf!(dir)
    end)

    owner = self()
    {:ok, token} = Aiur.ClientTokens.create("ogm-host", "write")
    {:ok, read_token} = Aiur.ClientTokens.create("ogm-reader", "read")
    EndpointStubs.put(held_agent_conversation_opts: options(dir, owner))

    %{token: token, read_token: read_token, dir: dir}
  end

  test "private input never appears in the public issue or queues work on start", %{token: token} do
    response =
      request(:post, @start, token, %{
        "private_context_ref" => "ogm:context-123",
        "text" => "private exact words",
        "title" => "private summary",
        "logs" => "private stack trace",
        "owner" => "private-user"
      })

    assert response.status == 201

    assert %{"status" => "held", "private_context_ref" => "ogm:context-123", "conversation_id" => id, "expires_at_ms" => 16_000} =
             Jason.decode!(response.resp_body)

    assert_received {:filed, attrs, opts}
    assert opts[:reason] == "Private held agent conversation"
    assert opts[:publish_review] == false
    assert attrs == %{title: "Private agent conversation", body: "<!-- aiur:held-conversation:owner/repo:#{id} -->", labels: ["agent:conversation"]}
    issue = Normalize.normalize_issue(%{"number" => 1405, "state" => "open", "labels" => Enum.map(attrs.labels, &%{"name" => &1})}, "owner", "repo", "agent")
    assert is_nil(issue.state)
    refute_received {:queue, _, _, _}
    refute_received :refresh
  end

  test "a trusted todo label cannot bypass the local release receipt", %{token: token, dir: dir} do
    held = start_held(token)
    assert_received {:filed, %{body: marker}, _reason}

    issue = %Aiur.Issue{id: "1405", identifier: "1405", title: "Private agent conversation", state: "todo", url: held["url"], description: marker}
    decision = fn -> Decision.decide(issue, "maintainer", nil, nil, [], MapSet.new(["maintainer"]), receipt_dir: {:ok, dir}) end

    assert decision.() == {false, "private_conversation_not_released"}

    assert release_with_cap(held, token).status == 200
    assert decision.() == {true, "label_applier"}
  end

  test "release requires a cap and queues exactly once even on concurrent calls", %{token: token} do
    held = start_held(token)
    assert request(:get, held["status_url"], token).status == 200
    assert request(:post, held["release"], token).status == 409
    refute_received {:queue, _, _, _}

    tasks = for _ <- 1..2, do: Task.async(fn -> release_with_cap(held, token) end)

    for response <- Task.await_many(tasks) do
      assert response.status == 200
      assert Jason.decode!(response.resp_body)["status"] == "released"
    end

    assert_received {:queue, "1405", "todo", [writer: :held_conversation_release, expected_state: :none]}
    assert_received :refresh
    assert_received {:published, "executor.agent_conversation.started", %{ticket: "1405", url: "https://github.com/owner/repo/issues/1405"}, [source: :internal]}
    refute_received {:queue, _, _, _}
    refute_received :refresh
    refute_received {:published, _, _, _}
    assert release_with_cap(held, token).status == 200
    refute_received {:queue, _, _, _}
    refute_received {:published, _, _, _}
  end

  test "a release interrupted after admission still fences messages on an exhausted cap", %{token: token} do
    held = start_held(token)
    Process.put(:queue_result, {:error, :timeout})
    assert release_with_cap(held, token).status == 503
    assert %{"status" => "releasing"} = Jason.decode!(request(:get, held["status_url"], token).resp_body)
    sink = start_supervised!({MessageSink, self()})
    EndpointStubs.put(orchestrator: sink, dashboard_writable: true)

    Process.put(:cap, {:ok, %{"state" => "budget_exhausted"}})
    assert request(:post, held["messages"], token, %{"text" => "keep going"}).status == 409
    refute_received {:worker_message, _, _}

    Process.put(:queue_result, :ok)
    assert request(:post, held["release"], token).status == 409
    assert %{"status" => "releasing"} = Jason.decode!(request(:get, held["status_url"], token).resp_body)
    refute_received {:published, _, _, _}
  end

  test "a released conversation with an exhausted cap refuses messages", %{token: token} do
    held = start_held(token)
    assert release_with_cap(held, token).status == 200
    sink = start_supervised!({MessageSink, self()})
    EndpointStubs.put(orchestrator: sink, dashboard_writable: true)

    Process.put(:cap, {:ok, %{"state" => "budget_exhausted"}})
    response = request(:post, held["messages"], token, %{"text" => "keep going"})
    assert response.status == 409
    assert %{"error" => %{"code" => "spend_cap_exhausted"}} = Jason.decode!(response.resp_body)

    Process.put(:cap, {:ok, %{"state" => "settled"}})
    response = request(:post, held["messages"], token, %{"text" => "keep going"})
    assert response.status == 409
    assert %{"error" => %{"code" => "spend_cap_settled"}} = Jason.decode!(response.resp_body)

    Process.put(:cap, {:error, :spend_cap_not_found})
    assert request(:post, held["messages"], token, %{"text" => "keep going"}).status == 409
    refute_received {:worker_message, _, _}

    Process.put(:cap, {:ok, %{"state" => "active"}})
    assert request(:post, held["messages"], token, %{"text" => "keep going"}).status == 202
    assert_received {:worker_message, "1405", %{body: "keep going"}}
  end

  test "an expired held conversation never queues", %{token: token} do
    held = start_held(token)
    Process.put(:clock, @now + @ttl * 1_000)
    assert %{"status" => "expired"} = Jason.decode!(request(:get, held["status_url"], token).resp_body)
    assert release_with_cap(held, token).status == 410
    assert request(:post, held["messages"], token, %{"text" => "too late"}).status == 410
    refute_received {:queue, _, _, _}
    refute_received :refresh
  end

  test "a release retry reconciles a tracker write with a lost response", %{token: token} do
    held = start_held(token)
    Process.put(:queue_result, {:error, :timeout})
    assert release_with_cap(held, token).status == 503
    assert_received {:queue, "1405", "todo", [writer: :held_conversation_release, expected_state: :none]}

    Process.put(:queue_result, {:error, {:stale_issue_state, :none, "in-progress"}})
    assert release_with_cap(held, token).status == 200
    assert_received {:queue, "1405", "todo", [writer: :held_conversation_release, expected_state: :none]}
    assert_received :refresh

    assert release_with_cap(held, token).status == 200
    refute_received {:queue, _, _, _}
  end

  test "private start refuses a missing reference and requires a write token", %{token: token, read_token: read_token} do
    assert request(:post, @start, token, %{"text" => "private"}).status == 422
    assert request(:post, @start, nil, %{"private_context_ref" => "opaque"}).status == 401
    assert request(:post, @start, read_token, %{"private_context_ref" => "opaque"}).status == 403
    refute_received {:filed, _, _}
  end

  test "status, release, and messages require a bearer token even with dashboard credentials", %{token: token} do
    held = start_held(token)

    basic = request(:get, held["status_url"], :dashboard)
    assert basic.status == 401
    assert %{"error" => %{"code" => "unauthorized"}} = Jason.decode!(basic.resp_body)

    assert request(:get, held["status_url"], nil).status == 401
    assert request(:post, held["release"], nil).status == 401
    assert request(:post, held["messages"], nil, %{"text" => "private"}).status == 401
    refute_received {:queue, _, _, _}
  end

  test "messaging a held conversation uses the private worker queue without release", %{token: token} do
    held = start_held(token)
    sink = start_supervised!({MessageSink, self()})
    EndpointStubs.put(orchestrator: sink, dashboard_writable: true)

    response = request(:post, held["messages"], token, %{"text" => "private exact words", "message_id" => "msg-1"})

    assert response.status == 202
    assert %{"request_id" => 234} = Jason.decode!(response.resp_body)
    assert_received {:worker_message, "1405", %{body: "private exact words", message_id: "msg-1"}}
    refute_received {:queue, _, _, _}
  end

  defp options(dir, owner) do
    [
      receipt_dir: {:ok, dir},
      clock: fn -> Process.get(:clock, @now) end,
      ttl_seconds: @ttl,
      label_prefix: "agent",
      repository: fn -> {:ok, {"owner", "repo"}} end,
      create_issue: fn attrs, opts ->
        send(owner, {:filed, attrs, opts})
        {:ok, %{"number" => 1405, "url" => "https://github.com/owner/repo/issues/1405"}}
      end,
      spend_cap: fn "1405" -> Process.get(:cap, {:error, :spend_cap_not_found}) end,
      queue: fn ticket, state, opts ->
        send(owner, {:queue, ticket, state, opts})
        Process.get(:queue_result, :ok)
      end,
      refresh: fn -> send(owner, :refresh) end,
      publish: fn topic, payload, opts ->
        send(owner, {:published, topic, payload, opts})
        {:ok, 1, 1}
      end
    ]
  end

  defp start_held(token) do
    response = request(:post, @start, token, %{"private_context_ref" => "ogm:test"})
    assert response.status == 201
    Jason.decode!(response.resp_body)
  end

  defp release_with_cap(held, token) do
    Process.put(:cap, {:ok, %{amount: "1.00"}})
    request(:post, held["release"], token)
  end

  defp request(method, path, token, data \\ %{}) do
    request =
      conn(method, path, Jason.encode!(data))
      |> put_req_header("content-type", "application/json")
      |> put_req_header("origin", "http://127.0.0.1")
      |> put_req_header("x-aiur-request", "1")

    request
    |> authenticate(token)
    |> AiurWeb.Endpoint.call(AiurWeb.Endpoint.init([]))
  end

  defp authenticate(request, :dashboard),
    do: put_req_header(request, "authorization", "Basic " <> Base.encode64("operator:test-dashboard-secret"))

  defp authenticate(request, nil), do: request
  defp authenticate(request, token), do: put_req_header(request, "authorization", "Bearer #{token}")
end
