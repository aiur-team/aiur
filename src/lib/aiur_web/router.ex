defmodule AiurWeb.Router do
  @moduledoc """
  Router for Aiur's observability dashboard and API.
  """

  use Phoenix.Router
  import Phoenix.LiveView.Router

  alias AiurWeb.Routes.BuildActivityApi

  require BuildActivityApi

  pipeline :dashboard_auth do
    plug(:fetch_session)
    plug(:dashboard_basic_auth)
  end

  pipeline :browser_dashboard_auth do
    plug(:fetch_session)
    plug(:dashboard_basic_auth, browser?: true)
  end

  pipeline :auth_session do
    plug(:fetch_session)
    plug(AiurWeb.DashboardAuthRateLimit)
    plug(:protect_from_forgery)
    plug(:put_secure_browser_headers)
  end

  pipeline :auth_post do
    plug(:fetch_session)
    plug(AiurWeb.DashboardAuthRateLimit)
    plug(:protect_from_forgery)
  end

  pipeline :dashboard_auth_required do
    plug(:fetch_session)
    plug(AiurWeb.ClientTokenAuth, write?: true, required?: true)
  end

  pipeline :client_token_write do
    plug(:fetch_session)
    plug(AiurWeb.ClientTokenAuth, write?: true)
  end

  pipeline :client_token_read do
    plug(:fetch_session)
    plug(AiurWeb.ClientTokenAuth)
  end

  pipeline :conversation_settings_read do
    plug(:fetch_session)
    plug(AiurWeb.ConversationSettingsAuth)
  end

  pipeline :conversation_settings_write do
    plug(:fetch_session)
    plug(AiurWeb.ConversationSettingsAuth, write?: true)
  end

  # CORS runs first so the 401 for a signed-out page still carries CORS headers.
  pipeline :gateway_summary do
    plug(AiurWeb.DashboardCors)
    plug(:fetch_session)
    plug(AiurWeb.GatewaySummaryAuth)
  end

  # Browser writes from this gateway's own pages or a listed peer's page: preflighted, `X-Aiur-Request`, a session.
  pipeline :gateway_write do
    plug(AiurWeb.DashboardCors)
    plug(:fetch_session)
    plug(AiurWeb.GatewaySummaryAuth, write?: true)
    plug(:require_custom_header)
    plug(:require_dashboard_writable)
    plug(:verify_gateway_write_origin)
  end

  pipeline :control_token do
    plug(:fetch_session)
    plug(AiurWeb.ControlTokenAuth)
  end

  pipeline :executor_hook_delivery_auth do
    plug(AiurWeb.ExecutorHookAuth, delivery: true)
  end

  pipeline :executor_hook_auth do
    plug(AiurWeb.ExecutorHookAuth)
  end

  pipeline :supervisor_auth do
    plug(AiurWeb.SupervisorAuth)
  end

  # Ticket-scoped Commands API: the caller carries a short-lived grant minted
  # by a host server, never the instance supervisor credential.
  pipeline :commands_scope_auth do
    plug(AiurWeb.CommandsScopeAuth)
  end

  pipeline :build_activity_auth do
    plug(AiurWeb.CommandsScopeAuth, :build_activity)
  end

  pipeline :build_activity_project do
    plug(AiurWeb.ProjectScope, :required)
  end

  pipeline :ticket_detail_auth do
    plug(:fetch_session)
    plug(AiurWeb.TicketDetailAuth)
  end

  pipeline :ticket_detail_media_auth do
    plug(AiurWeb.TicketDetailMediaAuth)
  end

  # Operator↔Executor thread API: a host grant, a client token or the dashboard session.
  pipeline :executor_thread_read do
    plug(:fetch_session)
    plug(AiurWeb.ExecutorThreadAuth)
  end

  pipeline :executor_thread_write do
    plug(:fetch_session)
    plug(AiurWeb.ExecutorThreadAuth, write?: true)
  end

  # GitHub webhook deliveries carry no bearer token and no browser session:
  # they authenticate by HMAC signature over the raw body, so they need their
  # own pipeline rather than the dashboard or supervisor auth pipelines.
  pipeline :github_webhook do
    plug(AiurWeb.GithubWebhook.Auth)
  end

  pipeline :gateway_webhook_relay do
    plug(AiurWeb.GithubWebhook.RelayAuth)
    plug(AiurWeb.GithubWebhook.Auth)
  end

  # Auth runs first, so a pages-off run answers a page exactly like an unknown path.
  pipeline :dashboard_pages do
    plug(AiurWeb.DashboardPagesGate)
  end

  pipeline :browser do
    plug(AiurWeb.FinancialDataAccess, :persist_session)
    plug(:fetch_live_flash)
    plug(:put_root_layout, html: {AiurWeb.Layouts, :root})
    plug(:protect_from_forgery)
    plug(:put_secure_browser_headers)
  end

  pipeline :secure_document do
    plug(:put_secure_browser_headers)
  end

  # CSRF defense for the bare REST JSON write endpoints. `Plug.CSRFProtection`
  # is the wrong tool here — it depends on a session-stored token, and the
  # API isn't driven by our own LiveView (curl + 3rd-party scripts are
  # legitimate callers as long as they come from the Executor’s machine).
  # Defense: Origin/Referer must match the dashboard's own origin (or
  # loopback equivalents), AND a custom `X-Aiur-Request: 1` header must
  # be present (browsers attaching this header on a same-origin XHR is
  # straightforward; cross-origin attackers can't set custom headers
  # without CORS preflight succeeding, and we never enable CORS).
  pipeline :api_write do
    plug(:verify_same_origin)
    plug(:require_custom_header)
  end

  # Gate the dashboard's agent-write endpoints (Executor chat, refresh, pause,
  # resume). Writes are enabled by default; set
  # `observability.dashboard_writable: false` to disable them.
  # The TUI's pane endpoints and the RC claude-hook are intentionally NOT
  # behind this gate (see the route scopes below).
  pipeline :require_writable do
    plug(:require_dashboard_writable)
  end

  alias AiurWeb.Routes.{Api, Capabilities, CommandsApi, Control, DashboardPages, Decisions, Events, GatewayHello, GatewayPause, GatewaySummary, GithubWebhook, Streamdeck}

  require AiurWeb.Routes.{Api, Capabilities, CommandsApi, Control, DashboardPages, Decisions, GatewayHello, GatewayPause, GatewaySummary, GithubWebhook, Events, Streamdeck}
  alias AiurWeb.Api.UsageProgressRoutes
  require UsageProgressRoutes

  # The receiver must precede every dashboard scope.
  GithubWebhook.receiver()
  GatewayHello.receiver()

  scope "/", AiurWeb do
    pipe_through(:executor_hook_delivery_auth)
    post("/api/v1/executor/hook/deliver", ExecutorHookDeliveryController, :create)
  end

  scope "/", AiurWeb do
    pipe_through(:executor_hook_auth)
    post("/api/v1/executor/hook", ExecutorHookController, :create)
    match(:*, "/api/v1/executor/hook", ExecutorHookController, :method_not_allowed)
  end

  get("/healthz", AiurWeb.PublicHealthController, :live)
  get("/readyz", AiurWeb.PublicHealthController, :live)

  scope "/auth" do
    pipe_through(:auth_session)
    get("/login", AiurWeb.DashboardAuthController, :login)
    get("/google", AiurWeb.DashboardAuthController, :google)
    get("/google/callback", AiurWeb.DashboardAuthController, :google_callback)
  end

  scope "/auth" do
    pipe_through(:auth_post)
    post("/logout", AiurWeb.DashboardAuthController, :logout)
    post("/passkeys/authentication/challenge", AiurWeb.DashboardAuthController, :authentication_challenge)
    post("/passkeys/authentication/finish", AiurWeb.DashboardAuthController, :authentication_finish)
    post("/passkeys/registration/challenge", AiurWeb.DashboardAuthController, :registration_challenge)
    post("/passkeys/registration/finish", AiurWeb.DashboardAuthController, :registration_finish)
  end

  # Decision routes and catches must precede generic issue reads.
  CommandsApi.reads()
  CommandsApi.mutations()
  CommandsApi.method_catches()
  BuildActivityApi.routes()

  scope "/", AiurWeb do
    pipe_through(:ticket_detail_auth)
    get("/api/v1/tickets/:identifier/detail/stream", TicketDetailApiController, :stream)
    get("/api/v1/tickets/:identifier/detail", TicketDetailApiController, :show)
    match(:*, "/api/v1/tickets/:identifier/detail", TicketDetailApiController, :method_not_allowed)
  end

  scope "/", AiurWeb do
    pipe_through(:ticket_detail_media_auth)
    get("/api/v1/tickets/:identifier/media/:media_id", TicketDetailApiController, :media)
  end

  scope "/", AiurWeb do
    pipe_through(:supervisor_auth)
    post("/api/v1/tickets/grants", TicketDetailApiController, :mint_grant)
    post("/api/v1/agent-conversations/:conversation_id/settings/grants", AgentConversationSettingsApiController, :grant)
  end

  Decisions.mutations()
  Decisions.reads()
  Decisions.method_catches()
  Control.calls()

  if Mix.env() in [:dev, :test] do
    scope "/" do
      pipe_through([:client_token_write, :api_write])
      post("/api/v1/memory/issues", Elixir.AiurWeb.Api.MemoryIssueController, :create)
      match(:*, "/api/v1/memory/issues", Elixir.AiurWeb.Api.MemoryIssueController, :method_not_allowed)
    end
  end

  DashboardPages.static_assets()
  DashboardPages.pages()
  # Before Api.agent_writes(): `/api/v1/:issue_identifier/pause` would capture `gateway`.
  GatewayPause.writes()
  Api.agent_writes()
  Api.machine_writes()
  Events.session()
  Streamdeck.session()
  Capabilities.reads()
  # Per-ticket usage read (#5692).
  alias AiurWeb.Routes.Usage
  require Usage
  Usage.mutations()
  Usage.reads()
  UsageProgressRoutes.reads()

  # Account and rate-limit snapshot (#5697).
  scope "/" do
    pipe_through([:client_token_write, :api_write, :require_writable])
    post("/api/v1/usage/gas", AiurWeb.UsageGasApiController, :create)
    match(:*, "/api/v1/usage/gas", AiurWeb.UsageGasApiController, :method_not_allowed)
  end

  scope "/" do
    pipe_through(:client_token_read)
    get("/api/v1/usage/accounts", AiurWeb.UsageAccountsApiController, :show)
    match(:*, "/api/v1/usage/accounts", AiurWeb.UsageAccountsApiController, :method_not_allowed)
    get("/api/v1/usage/users/:user_id", AiurWeb.UsageAccountingApiController, :show)
    match(:*, "/api/v1/usage/users/:user_id", AiurWeb.UsageAccountingApiController, :method_not_allowed)
    get("/api/v1/usage", AiurWeb.UsageApiController, :index)
    match(:*, "/api/v1/usage", AiurWeb.UsageApiController, :method_not_allowed)
    get("/api/v1/usage/:provider", AiurWeb.UsageApiController, :show)
    match(:*, "/api/v1/usage/:provider", AiurWeb.UsageApiController, :method_not_allowed)
    # Capacity ("Energy") view (#7893).
    get("/api/v1/capacity", AiurWeb.CapacityApiController, :show)
    match(:*, "/api/v1/capacity", AiurWeb.CapacityApiController, :method_not_allowed)
  end

  scope "/", AiurWeb do
    pipe_through(:client_token_read)
    get("/api/v1/conversations/resolve", ConversationApiController, :resolve)
    get("/api/v1/conversations/:conversation_id/entries", ConversationApiController, :entries)
    get("/api/v1/conversations/:conversation_id/sessions", ConversationApiController, :sessions)
    get("/api/v1/conversations/:conversation_id/anchors", ConversationApiController, :anchors)
    match(:*, "/api/v1/conversations/*path", ConversationApiController, :method_not_allowed_or_not_found)
  end

  scope "/", AiurWeb do
    pipe_through(:executor_thread_read)
    get("/api/v1/executor/thread", ExecutorThreadController, :show)
    get("/api/v1/executor/thread/messages", ExecutorThreadController, :index)
    get("/api/v1/executor/thread/attachments/:attachment_id", ExecutorThreadController, :attachment)
    match(:*, "/api/v1/executor/thread/attachments/:attachment_id", ExecutorThreadController, :method_not_allowed)
  end

  scope "/", AiurWeb do
    pipe_through(:client_token_read)
  end

  scope "/", AiurWeb do
    pipe_through([:executor_thread_write, :require_writable])
    post("/api/v1/executor/thread/messages", ExecutorThreadController, :create)
    post("/api/v1/executor/thread/uploads", ExecutorThreadController, :upload)
    match(:*, "/api/v1/executor/thread/uploads", ExecutorThreadController, :method_not_allowed)
  end

  # Only the instance supervisor mints a host grant.
  scope "/", AiurWeb do
    pipe_through([:supervisor_auth, :require_writable])
    post("/api/v1/executor/thread/grants", ExecutorThreadController, :mint_grant)
  end

  alias AiurWeb.Routes.WorkflowEngine, as: WorkflowEngineRoutes
  require WorkflowEngineRoutes
  WorkflowEngineRoutes.routes()
  GatewaySummary.reads()

  # Generic issue reads and the catch-all stay last.
  Api.reads_and_catch_all()

  @doc false
  @spec dashboard_basic_auth(Plug.Conn.t(), keyword()) :: Plug.Conn.t()
  def dashboard_basic_auth(conn, opts) do
    opts =
      case Map.fetch(conn.private, :aiur_dashboard_credentials) do
        {:ok, credentials} -> Keyword.put(opts, :credentials, credentials)
        :error -> opts
      end

    AiurWeb.FinancialDataAccess.authenticate_request(conn, opts)
  end

  # Origin/Referer allowlist. Parses exact origins and accepts the configured
  # dashboard host or loopback equivalents Executors typically use.
  defp verify_gateway_write_origin(conn, _opts) do
    listed? = match?([origin] when is_binary(origin), Plug.Conn.get_req_header(conn, "origin")) and AiurWeb.DashboardCors.listed_origin?(hd(Plug.Conn.get_req_header(conn, "origin")))

    if listed? or origin_allowed?(conn) do
      conn
    else
      conn
      |> Plug.Conn.put_resp_content_type("application/json")
      |> Plug.Conn.send_resp(403, ~s({"error":"origin not allowed"}))
      |> Plug.Conn.halt()
    end
  end

  defp verify_same_origin(conn, _opts) do
    if origin_allowed?(conn) do
      conn
    else
      conn
      |> Plug.Conn.put_resp_content_type("application/json")
      |> Plug.Conn.send_resp(403, ~s({"error":"origin not allowed"}))
      |> Plug.Conn.halt()
    end
  end

  # Rejects agent-write requests while the dashboard is read-only. Sources the
  # flag from the endpoint config (set by `Aiur.HttpServer`, overridable in
  # tests). The control endpoint defers this decision until after parsing the
  # allowlisted call so it can audit write-call refusals while still allowing
  # read-scope calls.
  defp require_dashboard_writable(conn, _opts) do
    if dashboard_writable?() or conn.path_info == ["api", "v1", "control"] do
      conn
    else
      conn
      |> Plug.Conn.put_resp_content_type("application/json")
      |> Plug.Conn.send_resp(403, ~s({"error":"dashboard is read-only"}))
      |> Plug.Conn.halt()
    end
  end

  defp dashboard_writable? do
    AiurWeb.EndpointConfig.get(:dashboard_writable) == true
  rescue
    _ -> false
  end

  defp require_custom_header(conn, _opts) do
    case Plug.Conn.get_req_header(conn, "x-aiur-request") do
      ["1"] ->
        conn

      _ ->
        conn
        |> Plug.Conn.put_resp_content_type("application/json")
        |> Plug.Conn.send_resp(403, ~s({"error":"missing X-Aiur-Request header"}))
        |> Plug.Conn.halt()
    end
  end

  defp origin_allowed?(conn) do
    case Plug.Conn.get_req_header(conn, "origin") do
      [origin] ->
        origin_matches_allowlist?(origin, conn, false)

      [] ->
        case Plug.Conn.get_req_header(conn, "referer") do
          [referer] -> origin_matches_allowlist?(referer, conn, true)
          [] -> false
          _ambiguous -> false
        end

      _ambiguous ->
        false
    end
  end

  defp origin_matches_allowlist?(value, conn, allow_path?) when is_binary(value) do
    case parse_web_origin(value, allow_path?) do
      {:ok, origin} -> origin in allowed_origins(conn)
      :error -> false
    end
  end

  defp allowed_origins(conn) do
    endpoint_origin = safe_endpoint_origin()

    [trusted_request_origin(conn), endpoint_origin, {"http", "localhost", 80}, {"https", "localhost", 443}]
    |> Enum.reject(&is_nil/1)
    |> Enum.flat_map(&expand_loopback_aliases/1)
    |> Enum.uniq()
  end

  defp trusted_request_origin(conn) do
    case request_origin(conn) do
      {_scheme, host, _port} = origin ->
        if loopback_host?(host), do: origin

      nil ->
        nil
    end
  end

  defp request_origin(%Plug.Conn{scheme: scheme, host: host, port: port})
       when scheme in [:http, :https] and is_binary(host) and is_integer(port) do
    {Atom.to_string(scheme), String.downcase(host), port}
  end

  defp request_origin(_conn), do: nil

  defp safe_endpoint_origin do
    AiurWeb.Endpoint.url()
    |> parse_web_origin(false)
    |> case do
      {:ok, origin} -> origin
      :error -> nil
    end
  rescue
    _ -> nil
  end

  defp parse_web_origin(value, allow_path?) do
    uri = URI.parse(value)

    with scheme when scheme in ["http", "https"] <- normalize_scheme(uri.scheme),
         host when is_binary(host) and host != "" <- normalize_host(uri.host),
         true <- is_nil(uri.userinfo),
         true <- allow_path? or uri.path in [nil, ""],
         true <- allow_path? or is_nil(uri.query),
         true <- is_nil(uri.fragment),
         port when is_integer(port) and port in 1..65_535 <- effective_port(uri, scheme) do
      {:ok, {scheme, host, port}}
    else
      _invalid -> :error
    end
  rescue
    _invalid -> :error
  end

  defp normalize_scheme(scheme) when is_binary(scheme), do: String.downcase(scheme)
  defp normalize_scheme(_scheme), do: nil

  defp normalize_host(host) when is_binary(host), do: String.downcase(host)
  defp normalize_host(_host), do: nil

  defp effective_port(%URI{port: port}, _scheme) when is_integer(port), do: port
  defp effective_port(%URI{}, "http"), do: 80
  defp effective_port(%URI{}, "https"), do: 443

  defp expand_loopback_aliases({scheme, host, port} = origin) do
    if loopback_host?(host) do
      Enum.map(["localhost", "127.0.0.1", "::1"], &{scheme, &1, port})
    else
      [origin]
    end
  end

  defp loopback_host?(host), do: host in ["localhost", "127.0.0.1", "::1"]
end
