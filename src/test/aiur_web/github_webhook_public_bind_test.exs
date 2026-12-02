defmodule AiurWeb.GithubWebhookPublicBindTest do
  use Aiur.TestSupport.GithubWebhookReceiverCase

  alias Aiur.TestSupport.EndpointStubs
  alias AiurWeb.GithubWebhook

  @secret "s3cr3t-webhook-token"
  @payload ~s({"action":"submitted","number":1676})

  test "future regression guard: public proxy accepts signed webhook only on receiver path" do
    EndpointStubs.put(
      public_bind: true,
      dashboard_auth_required: true,
      browser_basic_auth: false,
      allowed_hosts: ["hooks.example.com"],
      trusted_proxies: ["10.0.0.0/8"]
    )

    signed =
      Plug.Test.conn(:post, GithubWebhook.path(), @payload)
      |> Map.put(:host, "hooks.example.com")
      |> Plug.Conn.put_req_header("content-type", "application/json")
      |> Plug.Conn.put_req_header("x-forwarded-proto", "https")
      |> Plug.Conn.put_req_header("x-forwarded-host", "hooks.example.com")
      |> Plug.Conn.put_req_header("x-hub-signature-256", signature(@secret, @payload))
      |> Map.put(:remote_ip, {10, 0, 0, 2})
      |> AiurWeb.TrustedProxy.apply_forwarded_headers(["10.0.0.0/8"])
      |> AiurWeb.Endpoint.call(AiurWeb.Endpoint.init([]))

    assert signed.status == 202
    assert signed.scheme == :https

    forged = deliver(@payload, signature: signature("wrong-secret", @payload))
    assert forged.status == 401

    neighboring =
      Plug.Test.conn(:get, "/api/v1/state")
      |> Plug.Test.init_test_session(%{})
      |> AiurWeb.Endpoint.call(AiurWeb.Endpoint.init([]))

    assert neighboring.status == 403
  end

  defp signature(secret, body) do
    "sha256=" <> Base.encode16(:crypto.mac(:hmac, :sha256, secret, body), case: :lower)
  end
end
