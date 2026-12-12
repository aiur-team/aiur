defmodule Aiur.Gateway.SnapshotTransportTest do
  use ExUnit.Case, async: true

  alias Aiur.Gateway.SnapshotTransport

  defmodule Stub do
    @moduledoc false
    import Plug.Conn

    def init(opts), do: opts

    def call(%{method: "GET", request_path: "/api/v1/gateway/snapshot"} = conn, opts) do
      send(opts[:test], {:request, get_req_header(conn, "authorization"), get_req_header(conn, "if-none-match")})

      if opts[:etag] in get_req_header(conn, "if-none-match") do
        send_resp(conn, 304, "")
      else
        body = Jason.encode!(%{contract: "aiur.gateway.snapshot", version: 1, gateway_id: "nook-id", projects: []})
        conn |> put_resp_content_type("application/json") |> put_resp_header("etag", opts[:etag]) |> send_resp(200, body)
      end
    end
  end

  test "authenticates a conditional snapshot pull and discards a different gateway identity" do
    etag = ~s("#{String.duplicate("a", 64)}")
    {:ok, pid} = Bandit.start_link(plug: {Stub, test: self(), etag: etag}, port: 0, ip: :loopback, startup_log: false)
    {:ok, {_ip, port}} = ThousandIsland.listener_info(pid)
    path = Path.join(System.tmp_dir!(), "aiur-peer-read-#{Ecto.UUID.generate()}")
    File.write!(path, "test-peer-token\n", [:exclusive])
    File.chmod!(path, 0o600)
    on_exit(fn -> File.rm(path) end)

    entry = %{"url" => "http://127.0.0.1:#{port}", "token_file" => path, "gateway_id" => "nook-id"}
    # The stub is reachable by construction; a 2.5 s production deadline would fail on a starved VM.
    assert {:ok, %{"gateway_id" => "nook-id"}, ^etag} = SnapshotTransport.fetch(entry, nil, 30_000)
    assert_receive {:request, ["Bearer test-peer-token"], []}, 500
    assert :not_modified = SnapshotTransport.fetch(entry, etag, 30_000)
    assert_receive {:request, ["Bearer test-peer-token"], [^etag]}, 500
    assert :error = SnapshotTransport.fetch(%{entry | "gateway_id" => "another-id"}, nil, 30_000)
  end

  test "only a failed connection is unreachable" do
    {:ok, socket} = :gen_tcp.listen(0, ip: :loopback)
    {:ok, port} = :inet.port(socket)
    :gen_tcp.close(socket)
    path = Path.join(System.tmp_dir!(), "aiur-peer-read-#{Ecto.UUID.generate()}")
    File.write!(path, "test-peer-token\n", [:exclusive])
    File.chmod!(path, 0o600)
    on_exit(fn -> File.rm(path) end)

    entry = %{"url" => "http://127.0.0.1:#{port}", "token_file" => path, "gateway_id" => "nook-id"}
    assert :unreachable = SnapshotTransport.fetch(entry, nil)
    assert :error = SnapshotTransport.fetch(%{entry | "token_file" => "/nonexistent/token"}, nil)
  end
end
