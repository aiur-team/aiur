defmodule AiurWeb.GatewayHelloControllerTest do
  use Aiur.TestSupport
  import Phoenix.ConnTest
  import Plug.Conn
  alias Aiur.Gateway.Invites
  alias AiurWeb.Endpoint
  @endpoint Endpoint

  @path "/api/v1/gateway/hello"

  setup context do
    config = Application.get_env(:aiur, Endpoint)

    Application.put_env(
      :aiur,
      Endpoint,
      Keyword.merge(config || [], server: false, gateway_hello: Map.get(context, :hello, true), dashboard_auth_required: true, secret_key_base: String.duplicate("s", 64))
    )

    Aiur.TestSupport.start_owned_endpoint!()
    on_exit(fn -> Application.put_env(:aiur, Endpoint, config) end)
    :ok
  end

  test "answers without credentials and identifies the local daemon instance" do
    previous = System.get_env("AIUR_INSTANCE_KEY")
    on_exit(fn -> if previous, do: System.put_env("AIUR_INSTANCE_KEY", previous), else: System.delete_env("AIUR_INSTANCE_KEY") end)
    System.put_env("AIUR_INSTANCE_KEY", "local-daemon")

    conn = get(build_conn(), @path)
    assert conn.status == 200
    body = json_response(conn, 200)
    assert Enum.sort(Map.keys(body)) == Enum.sort(~w(gateway_id gateway_label instance_key build tls_fingerprint_sha256 enrollment))
    assert body["instance_key"] == "local-daemon"
    assert body["enrollment"] == "closed"
    assert get_resp_header(conn, "cache-control") == ["no-store"]
  end

  @tag :tmp_dir
  test "hello publishes only the configured capability names", %{tmp_dir: dir} do
    path = Path.join(dir, "machine")
    old = Application.fetch_env(:aiur, :machine_settings_path)
    Application.put_env(:aiur, :machine_settings_path, path)
    File.write!(path, "gateway: {capabilities: ['assets:games', 'capability:gpu']}")

    on_exit(fn ->
      case old do
        {:ok, value} -> Application.put_env(:aiur, :machine_settings_path, value)
        :error -> Application.delete_env(:aiur, :machine_settings_path)
      end
    end)

    assert json_response(get(build_conn(), @path), 200)["capabilities"] == ["assets:games", "capability:gpu"]
  end

  test "enrollment is open exactly while an unused, unexpired invite exists" do
    path = Path.join(System.tmp_dir!(), "hello-invites-#{System.unique_integer([:positive])}.json")
    Application.put_env(:aiur, :gateway_invites_path, path)

    on_exit(fn ->
      Application.delete_env(:aiur, :gateway_invites_path)
      Aiur.TestCleanup.rm_rf!(path)
    end)

    assert json_response(get(build_conn(), @path), 200)["enrollment"] == "closed"
    {:ok, _} = Invites.create(["read"], 600)
    assert json_response(get(build_conn(), @path), 200)["enrollment"] == "open"
  end

  @tag hello: false
  test "answers 404 when server.gateway_hello is off" do
    assert get(build_conn(), @path).status == 404
  end

  test "POST is 405 with allow: GET, and other api paths still need a credential" do
    conn = post(build_conn(), @path)
    assert conn.status == 405
    assert get_resp_header(conn, "allow") == ["GET"]
    assert get(build_conn(), "/api/v1/state").status == 401
  end
end
