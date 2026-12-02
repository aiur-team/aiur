defmodule AiurWeb.TicketIntakeController do
  @moduledoc "Authenticated find-or-update endpoint for tracker tickets."

  use Phoenix.Controller, formats: [:json]

  alias Aiur.GitHub.TicketIntake

  plug(AiurWeb.ProjectScope, :required when action == :submit)

  @spec submit(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def submit(conn, params) do
    actor = "http:" <> (conn.assigns[:token_name] || "dashboard")
    render_result(conn, params["operation"], TicketIntake.submit(params, actor: actor))
  end

  @spec method_not_allowed(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def method_not_allowed(conn, _params) do
    conn
    |> Plug.Conn.put_resp_header("allow", "POST")
    |> put_status(405)
    |> json(%{error: "method_not_allowed"})
  end

  defp render_result(conn, "create", {:ok, result}), do: conn |> put_status(201) |> json(result)
  defp render_result(conn, _operation, {:ok, result}), do: json(conn, result)

  defp render_result(conn, _operation, {:error, {:intake_refused, code, review}}),
    do: conn |> put_status(409) |> json(Map.put(review, :error, code))

  defp render_result(conn, _operation, {:error, {:invalid_field, field}}),
    do: conn |> put_status(422) |> json(%{error: "invalid_field", field: field})

  defp render_result(conn, _operation, {:error, _reason}),
    do: conn |> put_status(503) |> json(%{error: "ticket_intake_unavailable"})
end
