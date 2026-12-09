defmodule AiurWeb.GithubWebhookPublicBindTest do
  use Aiur.TestSupport.GithubWebhookReceiverCase

  alias Aiur.TestSupport.EndpointStubs
  alias AiurWeb.GithubWebhook

  @secret "s3cr3t-webhook-token"
  @payload ~s({"action":"submitted","number":1676})

  test "future regression guard: public proxy accepts signed webhook only on receiver path" do
    test_pid = self()
    previous_delivery_fun = Application.get_env(:aiur, :github_webhook_deliver_fun)
    Application.put_env(:aiur, :github_webhook_deliver_fun, fn event, payload -> send(test_pid, {:delivered, event, payload}) && :ok end)

    on_exit(fn ->
      if is_nil(previous_delivery_fun) do
        Application.delete_env(:aiur, :github_webhook_deliver_fun)
      else
        Application.put_env(:aiur, :github_webhook_deliver_fun, previous_delivery_fun)
      end
    end)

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
      |> Plug.Conn.put_req_header("x-github-event", "issues")
      |> Plug.Conn.put_req_header("x-github-delivery", "public-bind-#{System.unique_integer([:positive])}")
      |> Plug.Conn.put_req_header("x-hub-signature-256", github_signature(@secret, @payload))
      |> Map.put(:remote_ip, {10, 0, 0, 2})
      |> AiurWeb.TrustedProxy.apply_forwarded_headers(["10.0.0.0/8"])
      |> AiurWeb.Endpoint.call(AiurWeb.Endpoint.init([]))

    assert signed.status == 202
    assert signed.scheme == :https
    assert_received {:delivered, "issues", %{"action" => "submitted", "number" => 1676}}

    forged = deliver(@payload, signature: github_signature("wrong-secret", @payload))
    assert forged.status == 401
    refute_received {:delivered, _, _}

    neighboring =
      Plug.Test.conn(:get, "/api/v1/state")
      |> Plug.Test.init_test_session(%{})
      |> AiurWeb.Endpoint.call(AiurWeb.Endpoint.init([]))

    assert neighboring.status == 403
  end
end
