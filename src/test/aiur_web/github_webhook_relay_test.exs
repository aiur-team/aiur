defmodule AiurWeb.GithubWebhookRelayTest do
  use Aiur.TestSupport

  import Aiur.TestSupport.GithubWebhookReceiverCase, only: [github_signature: 2]
  import Plug.Conn
  import Plug.Test

  alias Aiur.ClientTokens
  alias Aiur.Gateway.Identity
  alias Aiur.Identity.Machine
  alias Aiur.Webhooks.{DeliveryLog, Relay}
  alias AiurWeb.GithubWebhook

  @repo "owner/relay-fixture"
  @secret "repo-specific-relay-secret"
  @ingress_id "aaaaaaaaaaaaaaaaaaaaaaaaaa"

  setup %{test: test} do
    root = Path.join(System.tmp_dir!(), "#{test}-#{System.unique_integer([:positive])}")
    File.mkdir_p!(root)
    path = Aiur.Workflow.workflow_file_path()
    write_workflow_file!(path, tracker_kind: "github", tracker_repo: @repo)
    secrets = Path.join(root, "secrets.json")
    File.write!(secrets, Jason.encode!(%{@repo => @secret, "owner/another" => @secret}))
    File.chmod!(secrets, 0o600)

    File.write!(
      path,
      """

      webhooks:
        repos: [#{@repo}]
        secrets_file: #{secrets}
        relay_targets:
          #{@repo}: [offline, healthy]
          owner/another: [unused]
      """,
      [:append]
    )

    Aiur.Workflow.set_workflow_file_path(path)

    log =
      start_supervised!({DeliveryLog, name: __MODULE__.DeliveryLog, state_dir: Path.join(root, "delivery")})

    relay_env = %{
      webhook_delivery_log: log,
      webhook_relay_server: __MODULE__.Relay,
      gateway_registry_path: Path.join(root, "registry.yaml"),
      client_tokens_path: Path.join(root, "tokens.json")
    }

    old = Map.new(relay_env, fn {key, _} -> {key, Application.fetch_env(:aiur, key)} end)
    Enum.each(relay_env, fn {key, value} -> Application.put_env(:aiur, key, value) end)
    machine_keys = [{Machine, :boot_result}, {Machine, :boot_context}]
    previous_machine = Map.new(machine_keys, &{&1, :persistent_term.get(&1, :missing)})

    on_exit(fn ->
      Enum.each(old, &restore_app_env/1)
      Enum.each(previous_machine, &restore_machine/1)
      Aiur.TestCleanup.rm_rf!(root)
    end)

    assert {:ok, _} = Machine.ensure(dir: Path.join(root, "machine"))
    write_registry!(relay_env.gateway_registry_path)
    Aiur.TestSupport.start_owned_endpoint!()
    %{gateway: Identity.current().gateway_id}
  end

  test "only verified ingress deliveries fan out, and an unavailable peer is retried independently" do
    parent = self()
    clock = :atomics.new(1, signed: true)
    now = System.system_time(:millisecond)
    :atomics.put(clock, 1, now)

    relay =
      start_supervised!(
        {Relay,
         name: __MODULE__.Relay,
         clock: fn -> :atomics.get(clock, 1) end,
         record: fn _ -> :ok end,
         send: fn peer, delivery ->
           send(parent, {:attempt, peer, delivery})
           if peer == "healthy", do: :ok, else: :retry
         end}
      )

    body = body(@repo)
    assert send_to(GithubWebhook.path(), body, "invalid", "bad").status == 401

    assert send_to(GithubWebhook.path(), body, github_signature(@secret, body), "good").status ==
             202

    assert_receive {:attempt, "healthy", %{body: ^body, headers: headers}}, 2_000
    assert {"x-github-delivery", "good"} in headers
    assert_receive {:attempt, "offline", %{body: ^body, received_at: original_at}}, 2_000

    assert eventually(fn ->
             Enum.all?(:sys.get_state(relay).jobs, fn {_, job} -> job.ref == nil end)
           end)

    :atomics.put(clock, 1, now + 20_000)
    send(relay, :tick)
    assert_receive {:attempt, "offline", %{received_at: ^original_at}}, 2_000
    refute_received {:attempt, _, _}

    :atomics.put(clock, 1, now + 301_000)
    send(relay, :tick)
    assert eventually(fn -> :sys.get_state(relay).jobs == %{} end)
    refute_received {:attempt, _, _}
  end

  test "the enrolled ingress needs a fresh delivery, matching signature and local repo for an ack",
       %{gateway: gateway} do
    {:ok, token} = ClientTokens.create("ingress-token", "read", peer: @ingress_id)
    {:ok, unrelated} = ClientTokens.create("unlisted-token", "read", peer: @ingress_id)
    body = body(@repo)
    signed = github_signature(@secret, body)
    valid = relay_headers(token, gateway, System.system_time(:millisecond))
    path = GithubWebhook.relay_path()

    assert send_to(path, body, signed, "relay-id", []).status == 401

    assert send_to(
             path,
             body,
             signed,
             "relay-id",
             relay_headers(unrelated, gateway, System.system_time(:millisecond))
           ).status == 401

    assert send_to(
             path,
             body,
             signed,
             "relay-id",
             relay_headers(token, gateway, System.system_time(:millisecond) - 301_000)
           ).status == 401

    assert send_to(path, body, "invalid", "relay-id", valid).status == 401

    another = body("owner/another")

    assert send_to(path, another, github_signature(@secret, another), "wrong-repo", valid).status ==
             422

    for _ <- 1..2 do
      response = send_to(path, body, signed, "relay-id", valid)
      assert response.status == 202

      assert Jason.decode!(response.resp_body) == %{
               "gateway_id" => gateway,
               "status" => "accepted"
             }
    end
  end

  defp body(repo), do: Jason.encode!(%{"repository" => %{"full_name" => repo}})

  defp send_to(path, body, signature, id, headers \\ []) do
    request =
      Enum.reduce(headers, conn(:post, path, body), fn {key, value}, conn ->
        put_req_header(conn, key, value)
      end)
      |> put_req_header("content-type", "application/json")
      |> put_req_header("x-github-event", "ping")
      |> put_req_header("x-github-delivery", id)
      |> put_req_header("x-hub-signature-256", signature)

    AiurWeb.Endpoint.call(request, AiurWeb.Endpoint.init([]))
  end

  defp relay_headers(token, gateway, received_at) do
    [
      {"authorization", "Bearer " <> token},
      {"x-aiur-gateway-id", gateway},
      {"x-aiur-received-at", Integer.to_string(received_at)}
    ]
  end

  defp write_registry!(path) do
    File.write!(path, """
    version: 1
    instances:
      ingress:
        gateway_id: #{@ingress_id}
        allows:
          categories: [read]
          credentials: [ingress-token]
      healthy:
        gateway_id: bbbbbbbbbbbbbbbbbbbbbbbbbb
      offline:
        gateway_id: cccccccccccccccccccccccccc
      unused:
        gateway_id: dddddddddddddddddddddddddd
    """)
  end

  defp restore_app_env({key, {:ok, value}}), do: Application.put_env(:aiur, key, value)
  defp restore_app_env({key, :error}), do: Application.delete_env(:aiur, key)
  defp restore_machine({key, :missing}), do: :persistent_term.erase(key)
  defp restore_machine({key, value}), do: :persistent_term.put(key, value)

  defp eventually(fun), do: AiurWeb.DashboardLiveSupport.eventually(fun)
end
