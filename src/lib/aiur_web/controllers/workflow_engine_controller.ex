defmodule AiurWeb.WorkflowEngineController do
  use Phoenix.Controller, formats: [:json]
  import Plug.Conn, only: [put_status: 2]

  alias Aiur.WorkflowEngine

  plug(AiurWeb.ProjectScope, :required when action in [:types, :instances, :show, :timing, :start, :work, :edit_interpretation])

  @spec types(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def types(conn, _params), do: respond(conn, WorkflowEngine.list_types())

  @spec instances(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def instances(conn, _params), do: respond(conn, WorkflowEngine.instances())

  @spec show(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def show(conn, %{"ticket" => ticket}), do: respond(conn, WorkflowEngine.show(ticket))

  @spec timing(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def timing(conn, %{"ticket" => ticket}), do: respond(conn, WorkflowEngine.timing(ticket))

  @spec start(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def start(conn, %{"type" => type, "ticket" => ticket} = params), do: respond(conn, WorkflowEngine.start(type, ticket, params, Aiur.Project.via(WorkflowEngine)))
  def start(conn, _params), do: respond(conn, {:error, {:invalid_workflow, "expected type and ticket"}})

  @spec work(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def work(conn, %{"ticket" => ticket} = params), do: respond(conn, WorkflowEngine.work(ticket, params))

  @spec edit_interpretation(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def edit_interpretation(conn, %{"ticket" => ticket, "interpretation" => interpretation}),
    do: respond(conn, WorkflowEngine.edit_interpretation(ticket, interpretation))

  def edit_interpretation(conn, _params), do: respond(conn, {:error, {:invalid_workflow, "expected interpretation"}})

  @spec not_found(Plug.Conn.t(), map()) :: Plug.Conn.t()
  def not_found(conn, _params), do: respond(conn, {:error, :not_found})

  defp respond(conn, {:ok, result}), do: json(conn, %{data: result})
  defp respond(conn, {:error, :not_found}), do: error(conn, :not_found, "workflow_not_found")
  defp respond(conn, {:error, :workflow_exists}), do: error(conn, :conflict, "workflow_exists")
  defp respond(conn, {:error, :terminal_ticket}), do: error(conn, :conflict, "terminal_ticket")
  defp respond(conn, {:error, {:invalid_workflow, message}}), do: error(conn, :unprocessable_entity, "invalid_workflow", message)
  defp respond(conn, {:error, _reason}), do: error(conn, :service_unavailable, "workflow_unavailable")

  defp error(conn, status, code, message \\ nil) do
    conn |> put_status(status) |> json(%{error: %{code: code, message: message || code}})
  end
end
