defmodule AiurWeb.GatewaySnapshotController do
  @moduledoc "Local snapshot for peer pulls and the reconciled read model for this gateway's operators."

  use Phoenix.Controller, formats: [:json]
  import Plug.Conn

  alias Aiur.Gateway.{Grants, SnapshotCache}
  alias Aiur.Gateway.ReconciledView

  @spec local(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def local(conn, _params) do
    with true <- allowed?(conn.assigns[:gateway_reader], :local),
         # Serve only a current build. Peers stamp each answer with their own
         # fetch time, so a snapshot kept after a failed rebuild would look fresh.
         %{snapshot: snapshot, etag: etag, connectivity: "online"} when is_map(snapshot) <- SnapshotCache.local() do
      conn = conn |> put_resp_header("cache-control", "private, no-cache") |> put_resp_header("etag", etag)

      if etag in get_req_header(conn, "if-none-match") do
        send_resp(conn, 304, "")
      else
        json(conn, snapshot)
      end
    else
      false -> refuse(conn)
      _ -> conn |> put_resp_header("cache-control", "no-store") |> put_status(503) |> json(%{error: "snapshot_unavailable"})
    end
  end

  @spec reconciled(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def reconciled(conn, params) do
    if allowed?(conn.assigns[:gateway_reader], :reconciled) do
      view = ReconciledView.current(params["gateway"] || "all")
      conn |> put_resp_header("cache-control", "no-store") |> json(view)
    else
      refuse(conn)
    end
  end

  defp allowed?(nil, _scope), do: true
  defp allowed?(%{categories: categories, peer: nil}, _scope), do: "read" in categories

  defp allowed?(%{categories: categories, peer: peer, name: name}, :local),
    do: "read" in categories and Grants.allowed?(peer, name, :read) == :ok

  defp allowed?(_reader, _scope), do: false

  defp refuse(conn), do: conn |> put_resp_header("cache-control", "no-store") |> put_status(403) |> json(%{error: "read_not_granted"})
end
