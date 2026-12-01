defmodule AiurWeb.Routes.WorkflowEngine do
  @moduledoc false

  use AiurWeb.Kit, :routes

  defmacro routes do
    quote do
      scope "/api/v1/workflows", AiurWeb do
        pipe_through(:client_token_read)
        get("/types", WorkflowEngineController, :types)
        get("/instances/:ticket", WorkflowEngineController, :show)
      end

      scope "/api/v1/workflows", AiurWeb do
        pipe_through([:client_token_write, :api_write, :require_writable])
        post("/instances", WorkflowEngineController, :start)
        post("/instances/:ticket/work", WorkflowEngineController, :work)
      end

      scope "/api/v1/workflows", AiurWeb do
        pipe_through(:client_token_read)
        match(:*, "/*path", WorkflowEngineController, :not_found)
      end
    end
  end
end
