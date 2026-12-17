defmodule AiurWeb.Routes.Api do
  @moduledoc "Component routes expanded inside AiurWeb.Router."
  use AiurWeb.Kit, :routes

  # Settings pipelines and the supervisor-minted grant route; kept here so the router stays within its line limit.
  defmacro conversation_settings do
    quote do
      pipeline :conversation_settings_read do
        plug(:fetch_session)
        plug(AiurWeb.ConversationSettingsAuth)
      end

      pipeline :conversation_settings_write do
        plug(:fetch_session)
        plug(AiurWeb.ConversationSettingsAuth, write?: true)
      end

      scope "/", AiurWeb do
        pipe_through(:supervisor_auth)
        post("/api/v1/agent-conversations/:conversation_id/settings/grants", AgentConversationSettingsApiController, :grant)
      end
    end
  end

  defmacro agent_writes do
    quote do
      scope "/" do
        pipe_through([:conversation_settings_write, :api_write, :require_writable])
        put("/api/v1/agent-conversations/:conversation_id/settings", AiurWeb.AgentConversationSettingsApiController, :update)
      end

      # Agent-write endpoints driven from the browser/API. Writes are enabled by
      # default; set `observability.dashboard_writable: false` to make them read-only.
      scope "/" do
        pipe_through([:client_token_write, :api_write, :require_writable])

        post("/api/v1/refresh", AiurWeb.ObservabilityApiController, :refresh)
        match(:*, "/api/v1/refresh", AiurWeb.ObservabilityApiController, :method_not_allowed)
        post("/api/v1/ticket-intake", AiurWeb.TicketIntakeController, :submit)
        match(:*, "/api/v1/ticket-intake", AiurWeb.TicketIntakeController, :method_not_allowed)
        post("/api/v1/:issue_identifier/cancel", AiurWeb.TicketCancelApiController, :cancel)
        match(:*, "/api/v1/:issue_identifier/cancel", AiurWeb.TicketCancelApiController, :method_not_allowed)
        post("/api/v1/:issue_identifier/listen-mode", AiurWeb.ListenModeController, :update)
        post("/api/v1/agent-conversations/:conversation_id/messages", AiurWeb.HeldAgentConversationsApiController, :message)
        post("/api/v1/:issue_identifier/messages", AiurWeb.ObservabilityApiController, :send_message)
        match(:*, "/api/v1/:issue_identifier/messages", AiurWeb.ObservabilityApiController, :method_not_allowed)
        post("/api/v1/:issue_identifier/pause", AiurWeb.ObservabilityApiController, :pause)
        match(:*, "/api/v1/:issue_identifier/pause", AiurWeb.ObservabilityApiController, :method_not_allowed)
        post("/api/v1/:issue_identifier/resume", AiurWeb.ObservabilityApiController, :resume)
        match(:*, "/api/v1/:issue_identifier/resume", AiurWeb.ObservabilityApiController, :method_not_allowed)
      end
    end
  end

  defmacro machine_writes do
    quote do
      # Machine-to-machine write surfaces that are NOT browser-facing and must keep
      # working in read-only mode: the TUI's tmux pane key bindings (interrupt/hide,
      # see aiur.tmux.conf) and the RC claude lifecycle-hook sink (#367).
      scope "/" do
        pipe_through([:client_token_write, :api_write])

        post("/api/v1/pane/interrupt", AiurWeb.ObservabilityApiController, :pane_interrupt)
        match(:*, "/api/v1/pane/interrupt", AiurWeb.ObservabilityApiController, :method_not_allowed)
        post("/api/v1/pane/hide", AiurWeb.ObservabilityApiController, :pane_hide)
        match(:*, "/api/v1/pane/hide", AiurWeb.ObservabilityApiController, :method_not_allowed)
        post("/api/v1/:issue_identifier/claude-hook", AiurWeb.ObservabilityApiController, :claude_hook)
        match(:*, "/api/v1/:issue_identifier/claude-hook", AiurWeb.ObservabilityApiController, :method_not_allowed)
        post("/api/v1/operator/notify", AiurWeb.OperatorNotifyApiController, :create)
        post("/api/v1/agent-conversations/held", AiurWeb.HeldAgentConversationsApiController, :create)
        post("/api/v1/answer-turns/threads/:thread_ref/turns", AiurWeb.AnswerTurnsApiController, :create)
        post("/api/v1/agent-conversations/:conversation_id/release", AiurWeb.HeldAgentConversationsApiController, :release)
        post("/api/v1/agent-conversations", AiurWeb.AgentConversationsApiController, :create)
        match(:*, "/api/v1/agent-conversations", AiurWeb.AgentConversationsApiController, :method_not_allowed)
        match(:*, "/api/v1/operator/notify", AiurWeb.OperatorNotifyApiController, :method_not_allowed)
      end
    end
  end

  defmacro reads_and_catch_all do
    quote do
      scope "/" do
        pipe_through(:conversation_settings_read)
        get("/api/v1/agent-conversations/:conversation_id/settings", AiurWeb.AgentConversationSettingsApiController, :show)
      end

      scope "/" do
        pipe_through(:client_token_read)

        get("/api/v1/agent-conversations/:conversation_id", AiurWeb.HeldAgentConversationsApiController, :show)
        get("/api/v1/answer-turns", AiurWeb.AnswerTurnsApiController, :show)
        get("/api/v1/answer-turns/threads/:thread_ref", AiurWeb.AnswerTurnsApiController, :thread)
        get("/api/v1/answer-turns/reservations/:reservation_id", AiurWeb.AnswerTurnsApiController, :reservation)
        get("/api/v1/models", AiurWeb.ModelsApiController, :index)
        match(:*, "/api/v1/models", AiurWeb.ModelsApiController, :method_not_allowed)
        get("/api/v1/events", AiurWeb.EventsController, :index)
        get("/api/v1/events/catalog", AiurWeb.EventsController, :catalog)
        match(:*, "/api/v1/events", AiurWeb.EventsController, :method_not_allowed)
        match(:*, "/api/v1/events/catalog", AiurWeb.EventsController, :method_not_allowed)
        get("/api/v1/build-order", AiurWeb.BuildOrderApiController, :show)
        match(:*, "/api/v1/build-order", AiurWeb.BuildOrderApiController, :method_not_allowed)
        get("/api/v1/:issue_identifier/listen-mode", AiurWeb.ListenModeController, :show)
        match(:*, "/api/v1/:issue_identifier/listen-mode", AiurWeb.ListenModeController, :method_not_allowed)
        get("/api/v1/state", AiurWeb.ObservabilityApiController, :state)
        get("/api/v1/:issue_identifier/thread", AiurWeb.ConversationApiController, :worker_thread)
        get("/api/v1/:issue_identifier/thread/messages", AiurWeb.ConversationApiController, :thread)
        match(:*, "/api/v1/:issue_identifier/thread/messages", AiurWeb.ConversationApiController, :method_not_allowed_or_not_found)
        match(:*, "/api/v1/:issue_identifier/thread", AiurWeb.ConversationApiController, :method_not_allowed_or_not_found)
        get("/api/v1/:issue_identifier/events", AiurWeb.ObservabilityApiController, :events)
        match(:*, "/api/v1/:issue_identifier/events", AiurWeb.ObservabilityApiController, :method_not_allowed)
        get("/api/v1/:issue_identifier/messages/:request_id", AiurWeb.ObservabilityApiController, :message_receipt)
        match(:*, "/api/v1/:issue_identifier/messages/:request_id", AiurWeb.ObservabilityApiController, :method_not_allowed)
        get("/api/v1/:issue_identifier", AiurWeb.ObservabilityApiController, :issue)
        match(:*, "/", AiurWeb.ObservabilityApiController, :method_not_allowed)
        match(:*, "/api/v1/state", AiurWeb.ObservabilityApiController, :method_not_allowed)
        match(:*, "/api/v1/:issue_identifier", AiurWeb.ObservabilityApiController, :method_not_allowed)
        match(:*, "/*path", AiurWeb.ObservabilityApiController, :not_found)
      end
    end
  end
end
