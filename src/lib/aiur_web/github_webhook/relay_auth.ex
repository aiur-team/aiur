defmodule AiurWeb.GithubWebhook.RelayAuth do
  @moduledoc false

  @behaviour Plug
  import Plug.Conn

  alias Aiur.Gateway.{Identity, Registry}

  @replay_window_ms 5 * 60 * 1_000
  @clock_skew_ms 30_000

  @impl Plug
  def init(opts), do: opts

  @impl Plug
  def call(conn, _opts) do
    with [gateway_id] <- get_req_header(conn, "x-aiur-gateway-id"),
         %{gateway_id: ^gateway_id} <- Identity.current(),
         ["Bearer " <> token] <- get_req_header(conn, "authorization"),
         {:ok, %{peer: peer, name: name, categories: categories}} when is_binary(peer) <- Aiur.ClientTokens.authenticate_full(token),
         true <- "relay" in categories and enrolled_relay?(peer, name),
         [received] <- get_req_header(conn, "x-aiur-received-at"),
         {milliseconds, ""} <- Integer.parse(received),
         true <- fresh?(milliseconds),
         {:ok, received_at} <- DateTime.from_unix(milliseconds, :millisecond) do
      conn |> assign(:webhook_relay_at, received_at) |> assign(:webhook_gateway_id, gateway_id)
    else
      _rejected -> conn |> send_resp(401, "Unauthorized") |> halt()
    end
  end

  defp enrolled_relay?(peer, token_name) do
    case Registry.get() do
      {:ok, %{peers: peers, last_error: nil}} ->
        Enum.any?(peers, fn {_name, entry} -> entry.gateway_id == peer and "relay" in entry.categories and token_name in entry.credentials end)

      _unavailable ->
        false
    end
  end

  defp fresh?(received_at) do
    age = System.system_time(:millisecond) - received_at
    age >= -@clock_skew_ms and age < @replay_window_ms
  end
end
