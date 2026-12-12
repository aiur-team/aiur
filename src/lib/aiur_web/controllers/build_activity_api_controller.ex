defmodule AiurWeb.BuildActivityApiController do
  @moduledoc "A versioned, read-only Build Activity projection for an authorized embedding host."

  use Phoenix.Controller, formats: [:json]

  alias AiurWeb.BuildActivity.{Graph, Paging, Projection, Scope}
  alias AiurWeb.CommandsScopeAuth

  @spec mint(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def mint(conn, params) do
    case Scope.mint(conn, params) do
      {:ok, token} -> respond(conn, 201, token)
      _invalid -> error(conn, :invalid_scope)
    end
  end

  @spec snapshot(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def snapshot(conn, params) do
    with {:ok, scope} <- Scope.resolve(conn.assigns[:command_scope]),
         {:ok, secret} <- CommandsScopeAuth.activity_secret(conn),
         {:ok, limit} <- Paging.limit(params["limit"]),
         {:ok, doc} <- Projection.read(scope, 0, limit, options(conn)) do
      respond(conn, 200, Paging.attach(doc, secret, scope.binding, limit))
    else
      {:error, reason} -> error(conn, reason)
      :error -> error(conn, :unavailable)
    end
  end

  @spec history(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def history(conn, params) do
    with {:ok, scope} <- Scope.resolve(conn.assigns[:command_scope]),
         {:ok, secret} <- CommandsScopeAuth.activity_secret(conn),
         {:ok, limit} <- Paging.limit(params["limit"]),
         {:ok, page} <- Paging.verify(secret, params["cursor"], scope.binding, limit),
         {:ok, doc} <- Projection.read(scope, page.offset, limit, options(conn)),
         :ok <- same_version(doc, page.version) do
      doc = Paging.attach(doc, secret, scope.binding, limit)
      respond(conn, 200, %{"version" => doc["version"], "rows" => doc["sections"]["hist"], "history" => doc["history"]})
    else
      {:error, reason} -> error(conn, reason)
      :error -> error(conn, :unavailable)
    end
  end

  @spec build_order(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def build_order(conn, params) do
    with {:ok, scope} <- Scope.resolve(conn.assigns[:command_scope]),
         {:ok, doc} <- Graph.read(scope, params["root"], options(conn)) do
      respond(conn, 200, doc)
    else
      {:error, reason} -> error(conn, reason)
    end
  end

  @spec method_not_allowed(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def method_not_allowed(conn, _params) do
    conn |> Plug.Conn.put_resp_header("allow", "GET") |> error(:method_not_allowed)
  end

  defp options(conn), do: conn.private[:build_activity_opts] || []
  defp same_version(%{"version" => version}, version), do: :ok
  defp same_version(_doc, _version), do: {:error, :resync_required}

  defp error(conn, reason) do
    {status, message} =
      case reason do
        :invalid_scope -> {422, "Build Activity scope request is invalid"}
        :invalid_cursor -> {422, "Build Activity history cursor is invalid"}
        :invalid_request -> {422, "Build Activity request is invalid"}
        :not_found -> {404, "Build Activity scope was not found"}
        :method_not_allowed -> {405, "Method not allowed"}
        :resync_required -> {409, "Refresh the Build Activity snapshot before loading history"}
        :unavailable -> {503, "Build Activity is unavailable"}
      end

    respond(conn, status, %{error: %{code: reason, message: message}})
  end

  defp respond(conn, status, body) do
    conn |> Plug.Conn.put_resp_header("cache-control", "no-store") |> put_status(status) |> json(body)
  end
end
