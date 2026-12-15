defmodule AiurWeb.AgentConversationSettingsApiTest do
  use Aiur.TestSupport

  import Plug.Conn
  import Plug.Test

  alias Aiur.Codex.OperatorDelivery
  alias Aiur.{Issue, Workflow}
  alias Aiur.Muse.Turn
  alias Aiur.TestSupport.EndpointStubs
  alias Aiur.Tracker.ConversationReceipts

  @moduletag :tmp_dir
  @url "https://github.com/owner/repo/issues/1405"
  @marker "<!-- aiur:agent-conversation:owner/repo:chat-1 -->"
  @settings "/api/v1/agent-conversations/chat-1/settings"

  setup %{tmp_dir: root} do
    Aiur.TestSupport.start_owned_endpoint!()
    write_workflow_file!(Workflow.workflow_file_path(), agent_kind: "codex", agent_routing: %{1 => "codex:gpt-5.5:low"})
    previous_decision = Application.fetch_env(:aiur, :decision_state_dir)
    Application.put_env(:aiur, :decision_state_dir, Path.join(root, "decision"))
    {:ok, state_dir} = Aiur.Project.state_dir()
    previous_tokens = Application.get_env(:aiur, :client_tokens_path)
    previous_supervisor = System.get_env("AIUR_SUPERVISOR_TOKEN")
    System.put_env("AIUR_SUPERVISOR_TOKEN", String.duplicate("s", 64))
    Application.put_env(:aiur, :client_tokens_path, Path.join(root, "tokens.json"))

    on_exit(fn ->
      if previous_tokens, do: Application.put_env(:aiur, :client_tokens_path, previous_tokens), else: Application.delete_env(:aiur, :client_tokens_path)
      if previous_supervisor, do: System.put_env("AIUR_SUPERVISOR_TOKEN", previous_supervisor), else: System.delete_env("AIUR_SUPERVISOR_TOKEN")

      case previous_decision do
        {:ok, value} -> Application.put_env(:aiur, :decision_state_dir, value)
        :error -> Application.delete_env(:aiur, :decision_state_dir)
      end
    end)

    {:ok, owner} = Aiur.ClientTokens.create("owner", "write")
    {:ok, other} = Aiur.ClientTokens.create("other", "write")
    issue = %Issue{id: "1405", identifier: "1405", title: "Conversation", description: @marker, url: @url, labels: ["complexity:1", "agent:conversation"]}
    other_marker = "<!-- aiur:agent-conversation:owner/repo:another -->"
    other_issue = %{issue | id: "1406", identifier: "1406", description: other_marker, url: "https://github.com/owner/repo/issues/1406"}
    repository = fn -> {:ok, {"owner", "repo"}} end

    settings_opts = [
      receipt_dir: {:ok, state_dir},
      repository: repository,
      fetch_issue: fn
        "1405" -> {:ok, [issue]}
        "1406" -> {:ok, [other_issue]}
      end,
      runtime: fn _id -> {:ok, nil} end,
      select: fn issue -> {:ok, issue} end,
      catalog: fn "codex", "gpt-5.5" -> {:ok, %{model: "gpt-5.5", default_effort: "medium", efforts: ["low", "medium", "high"]}} end
    ]

    {:ok, receipt_path} = ConversationReceipts.path(@marker, settings_opts)
    :ok = Aiur.JsonStore.write(receipt_path, %{ticket: "1405", url: @url}, mode: 0o600)
    {:ok, other_receipt_path} = ConversationReceipts.path(other_marker, settings_opts)
    :ok = Aiur.JsonStore.write(other_receipt_path, %{ticket: "1406", url: other_issue.url}, mode: 0o600)
    EndpointStubs.put(conversation_settings_opts: settings_opts, dashboard_writable: true)
    %{owner: owner, other: other, issue: issue}
  end

  test "a grant reads routed values; owner and other clients get 404", ctx do
    grant = conversation_grant()
    response = request(:get, @settings, grant)
    assert response.status == 200
    assert ["no-store"] = get_resp_header(response, "cache-control")

    assert %{
             "backend" => %{"value" => "codex", "source" => "routing"},
             "model" => %{"value" => "gpt-5.5", "source" => "routing"},
             "effort" => %{"value" => "low", "source" => "routing"},
             "allowed_efforts" => ["low", "medium", "high"],
             "effort_override" => nil
           } = Jason.decode!(response.resp_body)

    assert request(:get, @settings, ctx.other).status == 404
    assert request(:put, @settings, ctx.other, %{"effort" => "high"}).status == 404
    assert request(:get, @settings, ctx.owner).status == 404
  end

  test "a valid write reaches the next provider turn and clearing restores routing", ctx do
    grant = conversation_grant()
    assert request(:put, @settings, grant, %{"effort" => "high"}).status == 204
    assert %{"effort" => %{"value" => "high", "source" => "override"}} = Jason.decode!(request(:get, @settings, grant).resp_body)

    port = Port.open({:spawn_executable, System.find_executable("cat") |> String.to_charlist()}, [:binary, :exit_status, {:line, 64_000}])
    stale = %{ctx.issue | selected_backend: "codex", selected_model: "stale-model"}
    session = %{port: port, thread_id: "thread", workspace: "/tmp/workspace", model: "gpt-5.5", effort: "low", turn_issue: stale, turn_issue_fetcher: fn ["1405"] -> {:ok, [ctx.issue]} end}
    assert {:ok, _id} = OperatorDelivery.send_operator_message(session, %{kind: :text, body: "next turn"})
    assert %{"method" => "turn/start", "params" => %{"model" => "gpt-5.5", "effort" => "high"}} = read_frame(port)
    Port.close(port)

    assert request(:put, @settings, grant, %{"effort" => nil}).status == 204
    assert %{"effort" => %{"value" => "low", "source" => "routing"}, "effort_override" => nil} = Jason.decode!(request(:get, @settings, grant).resp_body)
  end

  test "rejects unsupported or missing effort without changing the saved value" do
    grant = conversation_grant()
    assert request(:put, @settings, grant, %{"effort" => "high"}).status == 204
    assert request(:put, @settings, grant, %{"effort" => "xhigh"}).status == 422
    assert request(:put, @settings, grant, %{}).status == 422
    assert %{"effort_override" => "high"} = Jason.decode!(request(:get, @settings, grant).resp_body)
  end

  test "concurrent settings requests do not duplicate tracker reads", ctx do
    grant = conversation_grant()
    opts = AiurWeb.EndpointConfig.get(:conversation_settings_opts)
    owner = self()

    fetch = fn "1405" ->
      send(owner, :tracker_read_started)

      receive do
        :release -> {:ok, [ctx.issue]}
      end
    end

    EndpointStubs.put(conversation_settings_opts: Keyword.put(opts, :fetch_issue, fetch))
    task = Task.async(fn -> request(:get, @settings, grant) end)
    receive_barrier(:tracker_read_started)
    second = Task.async(fn -> request(:get, @settings, grant) end)
    assert Task.await(second).status == 503
    send(task.pid, :release)
    assert Task.await(task).status == 200
    refute_received :tracker_read_started
  end

  test "reports an incompatible routed effort until a supported override replaces it" do
    grant = conversation_grant()
    opts = AiurWeb.EndpointConfig.get(:conversation_settings_opts)
    catalog = fn "codex", "gpt-5.5" -> {:ok, %{model: "gpt-5.5", default_effort: "medium", efforts: ["medium", "high"]}} end
    EndpointStubs.put(conversation_settings_opts: Keyword.put(opts, :catalog, catalog))

    response = request(:get, @settings, grant)
    assert response.status == 409
    assert %{"error" => %{"code" => "invalid_routed_effort"}} = Jason.decode!(response.resp_body)
    assert request(:put, @settings, grant, %{"effort" => "high"}).status == 204
    assert %{"effort" => %{"value" => "high"}} = Jason.decode!(request(:get, @settings, grant).resp_body)
  end

  test "reads the route the next continuation uses and falls back to launch settings", ctx do
    grant = conversation_grant()
    opts = AiurWeb.EndpointConfig.get(:conversation_settings_opts)
    issue = ctx.issue
    runtime = %{backend: "codex", requested_model: "another-model", selected_model: "another-model", dispatch_route: "codex:another-model:high", launch_effort: "medium"}
    catalog = fn "codex", model -> {:ok, %{model: model, default_effort: "medium", efforts: ["low", "medium", "high"]}} end
    opts = opts |> Keyword.put(:fetch_issue, fn "1405" -> {:ok, [issue]} end) |> Keyword.put(:runtime, fn "1405" -> {:ok, runtime} end) |> Keyword.put(:catalog, catalog)
    EndpointStubs.put(conversation_settings_opts: opts)
    assert %{"model" => %{"value" => "gpt-5.5"}, "effort" => %{"value" => "low", "source" => "routing"}} = Jason.decode!(request(:get, @settings, grant).resp_body)

    issue = %{ctx.issue | labels: ["agent:conversation"]}
    EndpointStubs.put(conversation_settings_opts: Keyword.put(opts, :fetch_issue, fn "1405" -> {:ok, [issue]} end))
    assert %{"model" => %{"value" => "another-model"}, "effort" => %{"value" => "medium", "source" => "default"}} = Jason.decode!(request(:get, @settings, grant).resp_body)
  end

  test "reads provider defaults when routing does not set a model or effort", ctx do
    grant = conversation_grant()
    opts = AiurWeb.EndpointConfig.get(:conversation_settings_opts)
    issue = %{ctx.issue | labels: ["agent:conversation"]}
    catalog = fn "codex", nil -> {:ok, %{model: "provider-default", default_effort: "medium", efforts: ["low", "medium", "high"]}} end
    opts = opts |> Keyword.put(:fetch_issue, fn "1405" -> {:ok, [issue]} end) |> Keyword.put(:catalog, catalog)
    EndpointStubs.put(conversation_settings_opts: opts)

    assert %{"model" => %{"value" => "provider-default", "source" => "default"}, "effort" => %{"value" => "medium", "source" => "default"}} =
             Jason.decode!(request(:get, @settings, grant).resp_body)

    assert request(:put, @settings, grant, %{"effort" => "high"}).status == 204
  end

  test "a resumed worker reports the restored baseline after an override is cleared", ctx do
    grant = conversation_grant()
    opts = AiurWeb.EndpointConfig.get(:conversation_settings_opts)
    issue = %{ctx.issue | labels: ["agent:conversation"]}
    runtime = %{backend: "codex", requested_model: "gpt-5.5", launch_effort: "high"}
    opts = opts |> Keyword.put(:fetch_issue, fn "1405" -> {:ok, [issue]} end) |> Keyword.put(:runtime, fn "1405" -> {:ok, runtime} end)
    EndpointStubs.put(conversation_settings_opts: opts)
    assert :ok = Aiur.CodingAgent.put_conversation_effort("1405", "codex", "gpt-5.5", "high")
    assert request(:put, @settings, grant, %{"effort" => nil}).status == 204
    assert %{"effort" => %{"value" => "medium", "source" => "default"}} = Jason.decode!(request(:get, @settings, grant).resp_body)
  end

  test "clearing after a model change reports the new model default", ctx do
    grant = conversation_grant()
    opts = AiurWeb.EndpointConfig.get(:conversation_settings_opts)
    issue = %{ctx.issue | labels: ["model:codex-gpt-5.6-sol", "agent:conversation"]}
    runtime = %{backend: "codex", requested_model: "gpt-5.5", launch_effort: "high"}
    catalog = fn "codex", "gpt-5.6-sol" -> {:ok, %{model: "gpt-5.6-sol", default_effort: "medium", efforts: ["medium", "high"]}} end
    opts = opts |> Keyword.put(:fetch_issue, fn "1405" -> {:ok, [issue]} end) |> Keyword.put(:runtime, fn "1405" -> {:ok, runtime} end) |> Keyword.put(:catalog, catalog)
    EndpointStubs.put(conversation_settings_opts: opts)
    assert :ok = Aiur.CodingAgent.put_conversation_effort("1405", "codex", "gpt-5.5", "high")
    assert request(:put, @settings, grant, %{"effort" => nil}).status == 204
    assert %{"effort" => %{"value" => "medium", "source" => "default"}} = Jason.decode!(request(:get, @settings, grant).resp_body)
  end

  test "a cleared override reports unavailable when its default cannot be established", ctx do
    grant = conversation_grant()
    opts = AiurWeb.EndpointConfig.get(:conversation_settings_opts)
    issue = %{ctx.issue | labels: ["agent:conversation"]}
    runtime = %{backend: "codex", requested_model: "gpt-5.5", launch_effort: nil}
    catalog = fn "codex", "gpt-5.5" -> {:ok, %{model: "gpt-5.5", default_effort: nil, efforts: ["medium", "high"]}} end
    opts = opts |> Keyword.put(:fetch_issue, fn "1405" -> {:ok, [issue]} end) |> Keyword.put(:runtime, fn "1405" -> {:ok, runtime} end) |> Keyword.put(:catalog, catalog)
    EndpointStubs.put(conversation_settings_opts: opts)
    assert :ok = Aiur.CodingAgent.put_conversation_effort("1405", "codex", "gpt-5.5", "high")
    assert request(:put, @settings, grant, %{"effort" => nil}).status == 204
    assert request(:get, @settings, grant).status == 503
  end

  test "Muse validates its model variants and applies the override to its next turn", ctx do
    grant = conversation_grant()
    opts = AiurWeb.EndpointConfig.get(:conversation_settings_opts)
    runtime = %{backend: "muse", requested_model: "native-model", launch_effort: nil}
    catalog = fn "muse", "native-model" -> {:ok, %{model: "native-model", default_effort: nil, efforts: ["medium", "high"]}} end
    EndpointStubs.put(conversation_settings_opts: opts |> Keyword.put(:runtime, fn "1405" -> {:ok, runtime} end) |> Keyword.put(:catalog, catalog))

    assert %{"backend" => %{"value" => "muse"}, "allowed_efforts" => ["medium", "high"]} = Jason.decode!(request(:get, @settings, grant).resp_body)
    assert request(:put, @settings, grant, %{"effort" => "minimal"}).status == 422
    assert request(:put, @settings, grant, %{"effort" => "high"}).status == 204

    port = Port.open({:spawn_executable, System.find_executable("cat") |> String.to_charlist()}, [:binary, :exit_status, {:line, 64_000}])
    session = %{port: port, thread_id: "native-session", model: "native-model", effort: nil, turn_issue: ctx.issue, turn_issue_fetcher: fn ["1405"] -> {:ok, [ctx.issue]} end}
    assert Turn.turn_effort(session, ctx.issue) == "high"
    assert {:ok, _id} = Aiur.Muse.CodingAgent.send_operator_message(session, %{kind: :text, body: "next turn"})
    assert %{"method" => "turn/start", "params" => %{"reasoningEffort" => "high"}} = read_frame(port)
    assert request(:put, @settings, grant, %{"effort" => nil}).status == 204
    assert {:ok, _id} = Aiur.Muse.CodingAgent.send_operator_message(session, %{kind: :text, body: "cleared"})
    assert %{"params" => params} = read_frame(port)
    refute Map.has_key?(params, "reasoningEffort")
    Port.close(port)
  end

  test "a grant reaches only the conversation it names" do
    grant = conversation_grant()
    assert is_binary(grant)
    assert request(:get, @settings, grant).status == 200
    assert request(:put, @settings, grant, %{"effort" => "high"}).status == 204
    other_settings = "/api/v1/agent-conversations/another/settings"
    assert request(:get, other_settings, conversation_grant(other_settings)).status == 200
    assert request(:get, other_settings, grant).status == 404
    assert request(:get, @settings, "acs1.invalid").status == 401
  end

  # Guards the existing expiry contract against future regressions.
  test "expired conversation grants stay rejected" do
    grant = conversation_grant()
    "acs1." <> signed = grant
    salt = "agent-conversation-settings-v1"
    max_age = AiurWeb.ConversationSettingsAuth.max_age()
    assert {:ok, claims} = Phoenix.Token.verify(AiurWeb.Endpoint, salt, signed, max_age: max_age)
    expired_at = System.system_time(:second) - max_age - 1
    expired = "acs1." <> Phoenix.Token.sign(AiurWeb.Endpoint, salt, claims, signed_at: expired_at)

    assert request(:get, @settings, grant).status == 200
    assert request(:get, @settings, expired).status == 401
    assert request(:put, @settings, expired, %{"effort" => "high"}).status == 401
  end

  test "an override survives a compatible route change and can be cleared after an incompatible one" do
    grant = conversation_grant()
    assert :ok = Aiur.CodingAgent.put_conversation_effort("1405", "codex", "another-model", "high")
    assert %{"effort" => %{"value" => "high", "source" => "override"}} = Jason.decode!(request(:get, @settings, grant).resp_body)
    assert :ok = Aiur.CodingAgent.put_conversation_effort("1405", "codex", "another-model", "xhigh")
    assert request(:get, @settings, grant).status == 409
    assert request(:put, @settings, grant, %{"effort" => nil}).status == 204
    assert %{"effort" => %{"value" => "low"}} = Jason.decode!(request(:get, @settings, grant).resp_body)
  end

  test "a shared client credential cannot mint or use a conversation grant", ctx do
    assert request(:post, @settings <> "/grants", ctx.owner).status == 401
    assert request(:get, @settings, ctx.owner).status == 404
    assert request(:put, @settings, ctx.owner, %{"effort" => "high"}).status == 404
  end

  test "a legacy receipt without an owner binding is not claimed by a client", ctx do
    opts = AiurWeb.EndpointConfig.get(:conversation_settings_opts)
    {:ok, receipt} = AiurWeb.AgentConversationSettings.lookup("chat-1", opts)
    refute Map.has_key?(receipt, "owner_credential")
    assert request(:get, @settings, ctx.owner).status == 404
    assert request(:get, @settings, ctx.other).status == 404
    grant = conversation_grant()
    assert request(:get, @settings, grant).status == 200
    "acs1." <> signed = grant
    assert {:ok, claims} = Phoenix.Token.verify(AiurWeb.Endpoint, "agent-conversation-settings-v1", signed, max_age: 86_400)
    raw_digest = :crypto.hash(:sha256, String.duplicate("s", 64)) |> Base.encode16(case: :lower)
    refute claims["issuer"] == raw_digest
    System.put_env("AIUR_SUPERVISOR_TOKEN", String.duplicate("t", 64))
    assert request(:get, @settings, grant).status == 401
  end

  defp conversation_grant(path \\ @settings) do
    response = request(:post, path <> "/grants", String.duplicate("s", 64))
    assert response.status == 201
    assert %{"token" => grant, "expires_in" => 86_400} = Jason.decode!(response.resp_body)
    grant
  end

  defp request(method, path, token, data \\ %{}) do
    conn(method, path, Jason.encode!(data))
    |> put_req_header("content-type", "application/json")
    |> put_req_header("origin", "http://127.0.0.1")
    |> put_req_header("x-aiur-request", "1")
    |> put_req_header("authorization", "Bearer #{token}")
    |> AiurWeb.Endpoint.call(AiurWeb.Endpoint.init([]))
  end

  defp read_frame(port) do
    receive do
      {^port, {:data, {:eol, line}}} -> Jason.decode!(line)
    after
      1_000 -> flunk("no provider frame received")
    end
  end
end
