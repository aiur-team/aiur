defmodule AiurWeb.Routes.DashboardPages do
  @moduledoc "Component routes expanded inside AiurWeb.Router."
  use AiurWeb.Kit, :routes

  defmacro static_assets do
    quote do
      scope "/" do
        pipe_through([:browser_dashboard_auth, :dashboard_pages])

        get("/dashboard.css", AiurWeb.StaticAssetController, :dashboard_css)
        get("/ticket-context-dialog-hook.js", AiurWeb.StaticAssetController, :ticket_context_dialog_hook)
        get("/time-brush-hook.js", AiurWeb.StaticAssetController, :time_brush_hook)
        get("/decision-questions-validation.js", AiurWeb.StaticAssetController, :decision_questions_validation)
        get("/projects-home-hook.js", AiurWeb.StaticAssetController, :projects_home_hook)
        get("/gateway-state.js", AiurWeb.StaticAssetController, :gateway_state)
        get("/gateway-view-hook.js", AiurWeb.StaticAssetController, :gateway_view_hook)
        get("/sortable-table-hook.js", AiurWeb.StaticAssetController, :sortable_table_hook)
        get("/streamdeck-emulator-hook.js", AiurWeb.StaticAssetController, :streamdeck_emulator_hook)
        get("/streamdeck-emulator-knob.js", AiurWeb.StaticAssetController, :streamdeck_emulator_knob)
        get("/aiur-dom-svg-layout-adapter.js", AiurWeb.StaticAssetController, :dom_svg_layout_adapter)
        get("/aiur-dom-svg-layout-loader.js", AiurWeb.StaticAssetController, :dom_svg_layout_loader)
        get("/aiur-dom-svg-layout/:module", AiurWeb.StaticAssetController, :dom_svg_layout_module)
        get("/aiur-logo.png", AiurWeb.StaticAssetController, :aiur_logo)
        get("/images/github-mark.svg", AiurWeb.StaticAssetController, :github_mark)
        get("/provider-assets/*provider_asset", AiurWeb.StaticAssetController, :provider_asset)
        get("/vendor/phoenix_html/phoenix_html.js", AiurWeb.StaticAssetController, :phoenix_html_js)
        get("/vendor/phoenix/phoenix.js", AiurWeb.StaticAssetController, :phoenix_js)
        get("/vendor/phoenix_live_view/phoenix_live_view.js", AiurWeb.StaticAssetController, :phoenix_live_view_js)
        get("/vendor/layout/:version/:digest/:asset", AiurWeb.StaticAssetController, :layout_asset)
      end
    end
  end

  defmacro pages do
    quote do
      scope "/" do
        pipe_through([:browser_dashboard_auth, :dashboard_pages, :browser])
        alias AiurWeb.Routes.Experiments, as: ExperimentsRoutes
        require ExperimentsRoutes

        get("/chat/:owner/:repository/:identifier", AiurWeb.ChatRedirectController, :show)
        get("/units", AiurWeb.UnitsRedirectController, :legacy)
        # The retired Models page (#8771); provider usage lives on the Build page.
        get("/models", AiurWeb.UnitsRedirectController, :legacy)
        get("/executor", AiurWeb.ExecutorRedirectController, :show)
        get("/decisions", AiurWeb.CommandsRedirectController, :legacy)
        get("/decisions/:decision_id", AiurWeb.CommandsRedirectController, :legacy)
        get("/build-orders", AiurWeb.BuildOrderRedirectController, :catalog)
        get("/build-orders/:root_number", AiurWeb.BuildOrderRedirectController, :root)

        live_session :dashboard,
          session: {AiurWeb.Conversation.Access, :session, []},
          on_mount: [AiurWeb.DashboardPagesGate, AiurWeb.FinancialDataAccess, AiurWeb.ProjectsHome.Gate, AiurWeb.ProjectScope] do
          live("/", AiurWeb.BuildLive, :build)
          live("/projects", AiurWeb.ProjectsHomeLive, :projects)
          live("/gateways", AiurWeb.GatewayLive, :gateways)
          live("/conversations/:conversation_id", AiurWeb.ConversationLive, :show)
          live("/commands", AiurWeb.DashboardLive, :decisions)
          live("/commands/:decision_id", AiurWeb.DashboardLive, :decision)
          live("/voice", AiurWeb.DashboardLive, :voice)
          live("/voice/history", AiurWeb.VoiceHistoryLive, :index)
          live("/voice/history/:conversation_id", AiurWeb.VoiceHistoryLive, :show)
          live("/build", AiurWeb.BuildLive, :build)
          live("/analytics", AiurWeb.AnalyticsLive, :analytics)
          ExperimentsRoutes.pages()
          live("/instances", AiurWeb.InstanceRosterLive, :instances)
          live("/post-deploy", AiurWeb.PostDeployLive, :index)
          live("/streamdeck", AiurWeb.StreamdeckLive, :streamdeck)
        end
      end

      scope "/" do
        pipe_through([:browser_dashboard_auth, :dashboard_pages, :secure_document])

        get("/build-order-documents/:owner/:repository/:root_number/:member_number", AiurWeb.PlanningDocumentController, :show)
        # Command media for the dashboard surfaces. The Decision API route needs
        # a supervisor bearer token a browser `<img>` cannot present, so the
        # dashboard renders the same attachment through the credential the page
        # itself was loaded with.
        get("/commands/:decision_id/media/:attachment_id", AiurWeb.DecisionMediaController, :show)
      end
    end
  end
end
