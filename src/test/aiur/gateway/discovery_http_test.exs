defmodule Aiur.Gateway.DiscoveryHttpTest do
  use ExUnit.Case, async: true

  alias Aiur.Gateway.Discovery

  defmodule Stub do
    @moduledoc false
    import Plug.Conn

    def init(opts), do: opts

    def call(%{request_path: "/off"} = conn, _), do: send_resp(conn, 404, "")
    def call(%{request_path: "/garbage"} = conn, _), do: send_resp(conn, 200, "<html>")
    def call(%{request_path: "/ok"} = conn, _), do: send_resp(conn, 200, ~s({"gateway_id":"g"}))
    def call(conn, _), do: send_resp(conn, 500, "")
  end

  # The stub answers in-process: a real listener let a starved CI runner hit the 2 s receive timeout (#7941).
  defp get(path), do: Discovery.http_get("http://gateway.test" <> path, plug: Stub)

  test "http_get keeps a disabled hello (404) apart from a garbage or failing one" do
    assert get("/off") == {:error, :hello_disabled}
    assert get("/garbage") == {:error, :unrecognised}
    assert get("/boom") == {:error, :unrecognised}
    assert get("/ok") == {:ok, %{"gateway_id" => "g"}}
  end
end
