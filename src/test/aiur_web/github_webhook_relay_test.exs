defmodule AiurWeb.GithubWebhookRelayTest do
  use Aiur.TestSupport

  import Aiur.TestSupport.GithubWebhookReceiverCase, only: [github_signature: 2]
  import Plug.Conn
  import Plug.Test

  alias Aiur.ClientTokens
  alias Aiur.Gateway.Identity
  alias Aiur.Identity.Machine
  alias Aiur.Webhooks.{DeliveryLog, Relay, RelayTransport}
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
        relay_allowed_hosts: [custom.gateway.example]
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
    %{gateway: Identity.current().gateway_id, root: root}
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
    {:ok, token} = ClientTokens.create("ingress-token", "write", peer: @ingress_id, categories: ["relay"])
    {:ok, unrelated} = ClientTokens.create("unlisted-token", "write", peer: @ingress_id, categories: ["relay"])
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

  test "relay sends only to HTTPS tailnet or explicitly allowed hosts and reports refused peers once", %{root: root} do
    parent = self()
    token_file = Path.join(root, "outbound-token")
    File.write!(token_file, "fixture-token")
    File.chmod!(token_file, 0o600)

    destinations = %{
      "magic" => "https://gateway.example.ts.net",
      "ip" => "https://100.127.255.255",
      "ipv6" => "https://[fd7a:115c:a1e0::2]",
      "magic-v6" => "https://ipv6.example.ts.net:8443",
      "custom" => "https://custom.gateway.example",
      "funnel" => "https://funnel.example.ts.net",
      "mixed" => "https://mixed.example.ts.net",
      "public" => "https://gateway.example.ts.net.other.example",
      "adjacent" => "https://100.128.0.1"
    }

    entries =
      Map.new(destinations, fn {peer, url} ->
        {peer, %{"gateway_id" => "#{peer}-gateway", "token_file" => token_file, "url" => url}}
      end)

    File.write!(Aiur.Gateway.Registry.path(), Jason.encode!(%{"version" => 1, "instances" => entries}))
    defaults = Req.default_options()
    on_exit(fn -> Req.default_options(defaults) end)

    Req.default_options(
      plug: fn conn ->
        [gateway_id] = get_req_header(conn, "x-aiur-gateway-id")
        send(parent, {:relay_request, gateway_id, conn.host, get_req_header(conn, "host")})
        conn |> put_status(202) |> Req.Test.json(%{"status" => "accepted", "gateway_id" => gateway_id})
      end
    )

    resolve = fn
      ~c"gateway.example.ts.net", :inet -> {:ok, [{100, 100, 0, 1}]}
      ~c"ipv6.example.ts.net", :inet -> {:error, :nxdomain}
      ~c"ipv6.example.ts.net", :inet6 -> {:ok, [{0xFD7A, 0x115C, 0xA1E0, 0, 0, 0, 0, 3}]}
      ~c"funnel.example.ts.net", :inet -> {:ok, [{192, 0, 2, 10}]}
      ~c"mixed.example.ts.net", :inet -> {:ok, [{100, 100, 0, 1}]}
      ~c"mixed.example.ts.net", :inet6 -> {:ok, [{0x2001, 0xDB8, 0, 0, 0, 0, 0, 1}]}
      _host, :inet6 -> {:error, :nxdomain}
    end

    relay =
      start_supervised!(
        {Relay,
         name: __MODULE__.Relay,
         targets: fn _ -> Map.keys(destinations) end,
         record: fn _ -> :ok end,
         send: &RelayTransport.send_delivery(&1, &2, resolve),
         alert: fn _topic, options -> send(parent, {:relay_attention, options}) end}
      )

    for _ <- 1..2 do
      Relay.offer(delivery(), relay)
      assert_receive {:relay_request, "magic-gateway", "100.100.0.1", ["gateway.example.ts.net"]}, 2_000
      assert_receive {:relay_request, "ip-gateway", "100.127.255.255", ["100.127.255.255"]}, 2_000
      assert_receive {:relay_request, "ipv6-gateway", "fd7a:115c:a1e0::2", ["[fd7a:115c:a1e0::2]"]}, 2_000
      assert_receive {:relay_request, "magic-v6-gateway", "fd7a:115c:a1e0::3", ["ipv6.example.ts.net:8443"]}, 2_000
      assert_receive {:relay_request, "custom-gateway", "custom.gateway.example", ["custom.gateway.example"]}, 2_000
      assert eventually(fn -> :sys.get_state(relay).jobs == %{} end)
    end

    messages =
      for _ <- 1..4 do
        assert_received {:relay_attention, [message: message, needs_attention: true]}
        message
      end

    assert Enum.any?(messages, &String.contains?(&1, "refused peer public (non_tailnet_host)"))

    for peer <- ~w(adjacent funnel mixed) do
      assert Enum.any?(messages, &String.contains?(&1, "refused peer #{peer} (non_tailnet_address)"))
    end

    refute_received {:relay_attention, _}
    refute_received {:relay_request, _, _, _}
  end

  test "a missing webhook-replay binary is reported once and queued jobs expire", %{root: root} do
    parent = self()
    %{received_at: now} = delivery = delivery()
    clock = :atomics.new(1, signed: true)
    :atomics.put(clock, 1, now)

    relay =
      start_supervised!(
        {Relay,
         name: __MODULE__.Relay,
         targets: fn _ -> ["peer"] end,
         record: fn _ -> :ok end,
         replay_path: Path.join(root, "webhook-replay"),
         clock: fn -> :atomics.get(clock, 1) end,
         alert: fn topic, options -> send(parent, {:relay_attention, topic, options}) end}
      )

    Relay.offer(delivery, relay)
    send(relay, :tick)
    assert_receive {:relay_attention, "system.github_webhook.replay_binary_missing", [message: message, needs_attention: true]}, 2_000
    assert message =~ "webhook-replay"
    assert map_size(:sys.get_state(relay).jobs) == 1

    :atomics.put(clock, 1, now + 300_000)
    send(relay, :tick)
    assert Map.take(:sys.get_state(relay), [:jobs, :bytes, :bytes_by_peer]) == %{jobs: %{}, bytes: 0, bytes_by_peer: %{}}
    refute_received {:relay_attention, _, _}
  end

  test "relay permission must be present on both the listed token and its peer", %{gateway: gateway} do
    {:ok, read} = ClientTokens.create("ingress-read", "read", peer: @ingress_id)
    {:ok, relay} = ClientTokens.create("ingress-token", "write", peer: @ingress_id, categories: ["read", "relay"])
    body = body(@repo)
    signed = github_signature(@secret, body)
    path = GithubWebhook.relay_path()
    now = System.system_time(:millisecond)

    assert send_to(path, body, signed, "read-only", relay_headers(read, gateway, now)).status == 401
    assert send_to(path, body, signed, "relay-granted", relay_headers(relay, gateway, now)).status == 202

    assert :ok =
             Aiur.Gateway.Registry.write(
               fn entries ->
                 put_in(entries, ["ingress", "allows", "categories"], ["read"])
               end,
               "test"
             )

    assert send_to(path, body, signed, "relay-revoked", relay_headers(relay, gateway, now)).status == 401
  end

  defp delivery, do: %{repo: @repo, body: body(@repo), headers: [], received_at: System.system_time(:millisecond)}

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
          categories: [read, relay]
          credentials: [ingress-token, ingress-read]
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
