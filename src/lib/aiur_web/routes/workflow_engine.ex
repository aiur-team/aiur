defmodule AiurWeb.Routes.WorkflowEngine do
  @moduledoc false

  use AiurWeb.Kit, :routes

  defmacro routes do
    quote do
      scope "/api/v1/workflows", AiurWeb do
        pipe_through(:client_token_read)
        get("/types", WorkflowEngineController, :types)
        get("/instances", WorkflowEngineController, :instances)
        get("/instances/:ticket", WorkflowEngineController, :show)
        get("/instances/:ticket/timing", WorkflowEngineController, :timing)
      end

      scope "/api/v1/workflows", AiurWeb do
        pipe_through([:client_token_write, :api_write, :require_writable])
        post("/instances", WorkflowEngineController, :start)
        post("/instances/:ticket/work", WorkflowEngineController, :work)
        patch("/instances/:ticket/interpretation", WorkflowEngineController, :edit_interpretation)
      end

      scope "/api/v1/workflows", AiurWeb do
        pipe_through(:client_token_read)
        match(:*, "/*path", WorkflowEngineController, :not_found)
      end
    end
  end
end
