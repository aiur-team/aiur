defmodule AiurWeb.Routes.BuildActivityApi do
  @moduledoc false

  defmacro routes do
    quote do
      scope "/", AiurWeb do
        pipe_through([:supervisor_auth, :build_activity_project])
        post("/api/v1/build-activity/grants", BuildActivityApiController, :mint)
      end

      scope "/", AiurWeb do
        pipe_through([:build_activity_auth, :build_activity_project])
        get("/api/v1/build-activity/snapshot", BuildActivityApiController, :snapshot)
        get("/api/v1/build-activity/history", BuildActivityApiController, :history)
        get("/api/v1/build-activity/build-order", BuildActivityApiController, :build_order)
        match(:*, "/api/v1/build-activity/snapshot", BuildActivityApiController, :method_not_allowed)
        match(:*, "/api/v1/build-activity/history", BuildActivityApiController, :method_not_allowed)
        match(:*, "/api/v1/build-activity/build-order", BuildActivityApiController, :method_not_allowed)
      end
    end
  end
end
