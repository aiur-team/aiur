defmodule Aiur.Gateway.ReworkControlTransportTest do
  use ExUnit.Case, async: true

  alias Aiur.Gateway.SnapshotTransport

  defmodule Stub do
    import Plug.Conn
    def init(opts), do: opts

    def call(%{method: "POST", request_path: "/api/v1/control"} = conn, opts) do
      {:ok, body, conn} = read_body(conn)
      payload = Jason.decode!(body)
      send(opts[:test], {:control, get_req_header(conn, "authorization"), payload})
      output = if payload["expression"] == "uncertain", do: "__AIUR_REWORK_UNCERTAIN__\n__AIUR_CONTROL_EXIT__:75\n", else: "queued\n__AIUR_CONTROL_EXIT__:0\n"
      response = %{contract: "aiur.control.result", contract_version: 1, gateway_id: "peer-id", output: output}
      conn |> put_resp_content_type("application/json") |> send_resp(200, Jason.encode!(response))
    end
  end

  test "forwards control with the registered token and checks the gateway identity" do
    {:ok, pid} = Bandit.start_link(plug: {Stub, test: self()}, port: 0, ip: :loopback, startup_log: false)
    {:ok, {_ip, port}} = ThousandIsland.listener_info(pid)
    path = Path.join(System.tmp_dir!(), "aiur-control-peer-#{Ecto.UUID.generate()}")
    File.write!(path, "test-peer-token\n", [:exclusive])
    File.chmod!(path, 0o600)
    on_exit(fn -> File.rm(path) end)
    entry = %{"url" => "http://127.0.0.1:#{port}", "token_file" => path, "gateway_id" => "peer-id"}

    assert :ok = SnapshotTransport.control(entry, "Aiur.AgentControlCLI.receive_remote_rework([])", timeout_ms: 30_000)
    assert_received {:control, ["Bearer test-peer-token"], %{"contract" => "aiur.control.call", "max_scope" => "write"}}
    assert {:error, :control_refused} = SnapshotTransport.control(%{entry | "gateway_id" => "different"}, "x", timeout_ms: 30_000)
    assert {:error, :delivery_uncertain} = SnapshotTransport.control(entry, "uncertain", timeout_ms: 30_000)
    GenServer.stop(pid)
  end
end
