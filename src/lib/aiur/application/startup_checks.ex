defmodule Aiur.Application.StartupChecks do
  @moduledoc """
  Boot-time validation and logging that runs in `Aiur.Application.start/2`
  before the supervision tree is built.
  """

  require Logger

  alias Aiur.CodingAgent.ProviderCredential
  alias Aiur.CodingAgent.RouteCredentials
  alias Aiur.Config, as: AiurConfig
  alias Aiur.Config.RoutingValue
  alias Aiur.GitHub.AuthPolicy
  alias Aiur.Orchestrator.HostedModeCheck

  @doc false
  @spec maybe_validate_environment() :: :ok
  def maybe_validate_environment do
    if Application.get_env(:aiur, :env) == :test do
      :ok
    else
      settings_result = Aiur.Config.settings_uncached()
      validate_environment(settings_result, System.get_env())
    end
  end

  @doc false
  @spec validate_environment(term(), map()) :: :ok
  def validate_environment(settings_result, env) do
    env = configure_codex_home(settings_result, env)
    settings = unwrap_settings(settings_result)

    validate_deployment_credentials!(settings, env)
    validate_auth_before_secrets!(settings, env)
    validate_outbound_export!(settings, env)
    clear_rotated_provider_auth_holds(settings, env)

    Aiur.Env.validate_startup!(env, require_github_credential: github_tracker?(settings))
    Aiur.Env.warn_disabled_integrations(env, settings)
    Aiur.Env.warn_precedence_conflicts()
  end

  @doc false
  @spec validate_github_auth(term(), map()) :: :ok | {:error, String.t()}
  def validate_github_auth({:ok, settings}, env), do: validate_github_auth(settings, env)

  def validate_github_auth(%{tracker: %{kind: "github"}} = settings, env) do
    AuthPolicy.auth_policy_error(settings, env)
  end

  def validate_github_auth(_settings, _env), do: :ok

  @doc false
  @spec validate_auth_before_secrets!(term(), map()) :: :ok
  def validate_auth_before_secrets!(settings, env) do
    case validate_github_auth(settings, env) do
      :ok -> :ok
      {:error, message} -> raise ArgumentError, message: message
    end

    validate_secrets!(settings, env)
  end

  @doc "Validates the secrets required by the active hosted configuration."
  @spec validate_secrets(term(), map()) :: :ok | {:error, [String.t()]}
  def validate_secrets({:ok, settings}, env), do: validate_secrets(settings, env)

  def validate_secrets(settings, env) when is_map(settings) and is_map(env) do
    if Aiur.Secrets.secrets_from_env?(env) do
      missing =
        []
        |> maybe_missing(github_tracker?(settings), github_secret_names(env), env)
        |> maybe_missing(linear_tracker?(settings), ["LINEAR_API_KEY"], env)
        |> maybe_missing(remote_host?(settings), ["AIUR_DASHBOARD_USERNAME", "AIUR_DASHBOARD_PASSWORD"], env)
        |> maybe_missing(webhooks_enabled?(settings) and is_nil(get_in(settings, [Access.key(:webhooks), Access.key(:secrets_file)])), ["AIUR_GITHUB_WEBHOOK_SECRET"], env)
        |> maybe_missing(non_persistent_state?(env), ["AIUR_SECRET_KEY_BASE"], env)
        |> maybe_missing(true, configured_route_secrets(settings, env), env)
        |> Kernel.++(missing_deployment_secrets(settings, env))
        |> Kernel.++(missing_host_allowlist(settings))
        |> Enum.uniq()

      if missing == [], do: :ok, else: {:error, ["missing required secrets: #{Enum.join(missing, ", ")}"]}
    else
      :ok
    end
  end

  def validate_secrets(_settings, _env), do: :ok

  @doc "Validates subscription credentials against the configured deployment kind."
  @spec validate_deployment_credentials(term(), map()) :: :ok | {:error, [String.t()]}
  def validate_deployment_credentials({:ok, settings}, env), do: validate_deployment_credentials(settings, env)

  def validate_deployment_credentials(%{instance: %{mode: "hosted", deployment_kind: kind}, agent: _agent} = settings, env)
      when kind in ["operator", "consumer"] and is_map(env) do
    subscription_errors =
      []
      |> then_if(
        kind == "consumer" and present_env?("CLAUDE_CODE_OAUTH_TOKEN", env),
        "CLAUDE_CODE_OAUTH_TOKEN is set for instance.deployment_kind consumer; consumer deployments may use API-key credentials only"
      )
      |> then_if(
        kind == "consumer" and codex_subscription_file?(env),
        "CODEX_HOME/auth.json contains subscription credentials for instance.deployment_kind consumer; use OPENAI_API_KEY instead"
      )

    errors = subscription_errors ++ missing_hosted_route_credentials(settings, env, kind)
    if errors == [], do: :ok, else: {:error, errors}
  end

  def validate_deployment_credentials(_settings, _env), do: :ok

  @doc "Raises an actionable error when deployment credentials violate the configured kind."
  @spec validate_deployment_credentials!(term(), map()) :: :ok
  def validate_deployment_credentials!(settings, env) do
    case validate_deployment_credentials(settings, env) do
      :ok -> :ok
      {:error, messages} -> raise ArgumentError, Enum.join(messages, "; ")
    end
  end

  defp missing_hosted_route_credentials(%{instance: %{mode: "hosted"}, agent: agent} = settings, env, kind) do
    routes = configured_routes(agent)

    Enum.flat_map(routes, fn route ->
      backend = RoutingValue.routing_backend(route)
      if hosted_route_credential?(backend, settings, env, kind), do: [], else: ["missing usable credential for #{route}: #{credential_variable(backend, settings)}"]
    end)
  end

  defp missing_hosted_route_credentials(_settings, _env, _kind), do: []

  @doc false
  @spec configure_codex_home(term(), map()) :: map()
  def configure_codex_home({:ok, %{instance: %{mode: "hosted"}}}, env) do
    state_dir = env["AIUR_BG_STATE_DIR"] || Path.expand("~/.config/aiur")

    codex_home =
      case env["CODEX_HOME"] do
        home when is_binary(home) and home != "" -> home
        _ -> Path.join(state_dir, "codex")
      end

    case File.mkdir_p(codex_home) do
      :ok ->
        :ok = File.chmod(codex_home, 0o700)
        System.put_env("CODEX_HOME", codex_home)
        Map.put(env, "CODEX_HOME", codex_home)

      {:error, reason} ->
        raise ArgumentError, "could not prepare persistent Codex state at #{codex_home}: #{inspect(reason)}"
    end
  end

  def configure_codex_home(_settings, env), do: env

  defp unwrap_settings({:ok, settings}), do: settings
  defp unwrap_settings(settings), do: settings

  defp configured_routes(agent) do
    routing =
      agent
      |> Map.get(:routing, %{})
      |> Map.values()
      |> List.flatten()

    (List.wrap(Map.get(agent, :priority, [])) ++ routing ++ List.wrap(Map.get(agent, :kind)))
    |> Enum.reject(&is_nil/1)
    |> Enum.uniq()
  end

  defp clear_rotated_provider_auth_holds(%{agent: agent} = settings, env) do
    agent
    |> configured_routes()
    |> Enum.map(&RoutingValue.routing_backend/1)
    |> Enum.reject(&is_nil/1)
    |> Enum.uniq()
    |> Enum.each(&reconcile_provider_auth_hold(&1, settings, env))
  end

  defp clear_rotated_provider_auth_holds(_settings, _env), do: :ok

  defp reconcile_provider_auth_hold(backend, settings, env) do
    fingerprint = ProviderCredential.fingerprint(backend, settings, env)
    ledger_path = auth_ledger_path(settings, env)
    held? = Aiur.ModelAvailability.auth_rejected?(backend, path: ledger_path)

    case Aiur.ModelAvailability.clear_changed_auth_hold(backend, fingerprint, path: ledger_path) do
      :ok ->
        if held? and not Aiur.ModelAvailability.auth_rejected?(backend, path: ledger_path) do
          Aiur.Signal.alert("system.provider.auth_rejected.#{backend}.resolved",
            reason: "The #{backend} credential changed; dispatch is available again.",
            needs_attention: false
          )
        end

        :ok

      {:error, reason} ->
        Logger.error("could not reconcile provider credential hold for #{backend}; keeping it in place: #{inspect(reason)}")
        :ok
    end
  end

  defp hosted_state_path(env), do: env["AIUR_BG_STATE_DIR"] || Path.expand("~/.config/aiur")

  defp auth_ledger_path(%{instance: %{mode: "hosted"}}, env), do: Path.join(hosted_state_path(env), "model-usage.json")
  defp auth_ledger_path(_settings, _env), do: Aiur.ModelAvailability.path()

  defp hosted_route_credential?("claude", _settings, env, "operator") do
    present_env?("CLAUDE_CODE_OAUTH_TOKEN", env) or present_env?("ANTHROPIC_API_KEY", env)
  end

  defp hosted_route_credential?("claude", _settings, env, "consumer"), do: present_env?("ANTHROPIC_API_KEY", env)

  defp hosted_route_credential?("codex", _settings, env, kind) do
    api_key? = present_env?("OPENAI_API_KEY", env) or codex_api_key_file?(env)
    subscription? = codex_subscription_file?(env)
    api_key? or (kind == "operator" and subscription?)
  end

  defp hosted_route_credential?(backend, settings, env, _kind) do
    missing_route_key(backend, Map.get(settings.agent, :backend_configs, %{}) || %{}, env) == nil
  end

  defp codex_api_key_file?(env), do: codex_auth_mode(env) == "apikey"
  defp codex_subscription_file?(env), do: codex_auth_mode(env) in ["chatgpt", "chatgptAuthTokens", "personalAccessToken"]

  defp codex_auth_mode(env) do
    case env["CODEX_HOME"] do
      home when is_binary(home) and home != "" ->
        with {:ok, content} <- File.read(Path.join(home, "auth.json")),
             {:ok, %{} = auth} <- Jason.decode(content) do
          auth["auth_mode"]
        else
          _ -> nil
        end

      _ ->
        nil
    end
  end

  defp credential_variable("claude", _settings), do: "CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY"
  defp credential_variable("codex", _settings), do: "CODEX_HOME/auth.json (persistent under AIUR_BG_STATE_DIR) or OPENAI_API_KEY"

  defp credential_variable(backend, settings) do
    custom = get_in(settings, [:agent, :backend_configs, backend, "api_key_env"])
    custom || RouteCredentials.missing_key_env(backend) || "configured API-key credential"
  end

  @doc "Validates the Standard Webhooks signing secret required by outbound export."
  @spec validate_outbound_export(term(), map()) :: :ok | {:error, [String.t()]}
  def validate_outbound_export({:ok, settings}, env), do: validate_outbound_export(settings, env)

  def validate_outbound_export(%{events: %{export: %{enabled: true, webhook_url: url}}}, env)
      when is_binary(url) and url != "" and is_map(env) do
    case env["AIUR_OUTBOUND_WEBHOOK_SECRET"] do
      secret when is_binary(secret) ->
        if valid_outbound_secret?(secret),
          do: :ok,
          else: {:error, ["AIUR_OUTBOUND_WEBHOOK_SECRET must be a whsec_ prefixed base64 encoding of exactly 32 bytes"]}

      _missing ->
        {:error, ["AIUR_OUTBOUND_WEBHOOK_SECRET is required when events.export.webhook_url is configured"]}
    end
  end

  def validate_outbound_export(_settings, _env), do: :ok

  @doc "Raises an actionable outbound export secret error without exposing the value."
  @spec validate_outbound_export!(term(), map()) :: :ok
  def validate_outbound_export!(settings, env) do
    case validate_outbound_export(settings, env) do
      :ok -> :ok
      {:error, [message]} -> raise ArgumentError, message: message
    end
  end

  @doc "Raises one safe error listing every missing hosted secret."
  @spec validate_secrets!(term(), map()) :: :ok
  def validate_secrets!(settings, env) do
    case validate_secrets(settings, env) do
      :ok -> :ok
      {:error, [message]} -> raise ArgumentError, message: message
    end
  end

  @doc "Runs the same hosted secret validation on demand."
  @spec validate_hosted_secrets() :: :ok | {:error, [String.t()]}
  def validate_hosted_secrets do
    if Aiur.Secrets.secrets_from_env?() do
      settings = Aiur.Config.settings_uncached()
      env = System.get_env()

      errors =
        [validate_secrets(settings, env), validate_outbound_export(settings, env)]
        |> Enum.flat_map(fn
          :ok -> []
          {:error, messages} -> messages
        end)

      if errors == [], do: :ok, else: {:error, errors}
    else
      :ok
    end
  end

  defp maybe_missing(acc, true, names, env), do: acc ++ Enum.reject(names, &present_env?(&1, env))
  defp maybe_missing(acc, _condition, _names, _env), do: acc

  defp present_env?(name, env), do: is_binary(env[name]) and String.trim(env[name]) != ""

  defp valid_outbound_secret?("whsec_" <> encoded) do
    case Base.decode64(encoded) do
      {:ok, decoded} -> byte_size(decoded) == 32
      :error -> false
    end
  end

  defp valid_outbound_secret?(_secret), do: false

  defp github_secret_names(env) do
    if present_env?("GITHUB_APP_ID", env) or present_env?("GITHUB_APP_INSTALLATION_ID", env) or
         present_env?("GITHUB_APP_PRIVATE_KEY", env) or present_env?("GITHUB_APP_PRIVATE_KEY_PATH", env) do
      []
      |> then_if_missing("GITHUB_APP_ID", present_env?("GITHUB_APP_ID", env))
      |> then_if_missing("GITHUB_APP_INSTALLATION_ID", present_env?("GITHUB_APP_INSTALLATION_ID", env))
      |> then_if_missing(
        "GITHUB_APP_PRIVATE_KEY or GITHUB_APP_PRIVATE_KEY_PATH",
        present_env?("GITHUB_APP_PRIVATE_KEY", env) or present_env?("GITHUB_APP_PRIVATE_KEY_PATH", env)
      )
    else
      if present_env?("GITHUB_TOKEN", env) or present_env?("GH_TOKEN", env), do: [], else: ["GITHUB_TOKEN or GH_TOKEN"]
    end
  end

  defp then_if_missing(names, _name, true), do: names
  defp then_if_missing(names, name, false), do: names ++ [name]

  defp then_if(errors, true, message), do: errors ++ [message]
  defp then_if(errors, false, _message), do: errors

  defp linear_tracker?(%{tracker: %{kind: "linear"}}), do: true
  defp linear_tracker?(_), do: false

  defp remote_host?(%{server: %{host: host}}), do: host not in [nil, "127.0.0.1", "localhost", "::1"]
  defp remote_host?(_), do: false

  defp missing_host_allowlist(%{server: %{host: host} = server}) do
    remote? = host not in [nil, "127.0.0.1", "localhost", "::1"]
    allowlist? = List.wrap(Map.get(server, :allowed_hosts)) != [] or present_config?(Map.get(server, :public_url))
    if remote? and not allowlist?, do: ["server.allowed_hosts or server.public_url"], else: []
  end

  defp missing_host_allowlist(_), do: []

  defp present_config?(value), do: is_binary(value) and String.trim(value) != ""

  defp webhooks_enabled?(%{webhooks: %{repos: repos}}), do: is_list(repos) and repos != []
  defp webhooks_enabled?(_), do: false

  defp non_persistent_state?(env), do: not Aiur.Secrets.truthy?(env["AIUR_STATE_PERSISTENT"])

  defp configured_route_secrets(%{agent: %{priority: routes} = agent}, env) when is_list(routes) do
    routes = if routes == [], do: [Map.get(agent, :kind)], else: routes
    backend_configs = Map.get(agent, :backend_configs, %{}) || %{}

    routes
    |> Enum.reject(&is_nil/1)
    |> Enum.map(&missing_route_key(&1, backend_configs, env))
    |> Enum.reject(&is_nil/1)
    |> Enum.uniq()
  end

  defp configured_route_secrets(_, _env), do: []

  defp missing_deployment_secrets(%{instance: %{mode: "hosted"}, agent: _agent} = settings, env) do
    case validate_deployment_credentials(settings, env) do
      :ok -> []
      {:error, errors} -> errors
    end
  end

  defp missing_deployment_secrets(_settings, _env), do: []

  defp missing_route_key(route, backend_configs, env) do
    backend = RoutingValue.routing_backend(route)
    custom_env = get_in(backend_configs, [backend, "api_key_env"])

    if is_binary(custom_env) and custom_env != "" do
      if present_env?(custom_env, env), do: nil, else: custom_env
    else
      RouteCredentials.missing_key_env(route, api_key_fetcher: fn name -> env[name] end)
    end
  end

  # The GitHub credential boot requirement only applies when the active tracker
  # is GitHub; a Linear or memory tracker has no GitHub credential to satisfy.
  defp github_tracker?(settings) do
    case settings do
      %{tracker: %{kind: kind}} -> kind == "github"
      _ -> true
    end
  end

  @doc "Validate hosted execution before any supervised service can dispatch an agent."
  @spec validate_hosted_mode({:ok, Aiur.Config.Schema.t()} | {:error, term()}, keyword()) :: :ok | {:error, term()}
  def validate_hosted_mode(settings, opts \\ [])

  def validate_hosted_mode({:ok, settings}, opts) do
    opts = Keyword.put_new_lazy(opts, :booted_mode, fn -> Application.get_env(:aiur, :booted_instance_mode) end)
    HostedModeCheck.validate(settings, opts)
  end

  def validate_hosted_mode({:error, reason}, _opts), do: {:error, reason}

  @doc "Raise an actionable startup error when hosted execution is unsafe."
  @spec validate_hosted_mode!({:ok, Aiur.Config.Schema.t()} | {:error, term()}, keyword()) :: :ok
  def validate_hosted_mode!(settings, opts \\ []) do
    case validate_hosted_mode(settings, opts) do
      :ok -> :ok
      {:error, reason} -> raise ArgumentError, AiurConfig.format_config_error(reason)
    end
  end

  @doc false
  @spec log_base_branch() :: :ok
  @spec log_base_branch(term()) :: :ok
  def log_base_branch(settings \\ AiurConfig.settings_uncached()) do
    Logger.info("aiur_boot phase=config base_branch=#{inspect(AiurConfig.base_branch(settings))}")
    :ok
  end

  @doc """
  Announces, once per boot, every `agent.priority` route that will be skipped
  because its API key is not set.

  A missing key stops being a hard error at dispatch and becomes a silent
  selection-time skip (#1923) — that is the whole point of writing
  `[claude, "openrouter:anthropic/claude-sonnet-5"]` while holding only the
  OpenRouter key. But a behaviour change from "crashes loudly" to "quietly not
  chosen" must not happen invisibly, so it is stated at boot rather than
  per claim, where it would become noise the operator learns to skip.
  """
  @spec log_route_credentials(term()) :: :ok
  def log_route_credentials(settings \\ AiurConfig.settings_uncached()) do
    settings |> priority_routes() |> RouteCredentials.log_startup_survey()
  end

  # `settings_uncached/0` yields `{:ok, schema}` on success and an error tuple
  # when the config is unreadable. Boot must survive the latter: a startup
  # notice is never worth crashing the node over.
  defp priority_routes({:ok, settings}), do: priority_routes(settings)
  defp priority_routes(%{agent: %{priority: routes}}) when is_list(routes), do: routes
  defp priority_routes(_settings), do: []

  @doc """
  Reject a no-dashboard launch when configured Remote Control sessions would
  lose the HTTP lifecycle-hook endpoint they require.

  The optional inputs keep this check pure in tests; production resolves both
  values from the active workflow config.
  """
  @spec validate_dashboard_compatibility(boolean(), keyword()) :: :ok | {:error, String.t()}
  def validate_dashboard_compatibility(no_dashboard?, opts \\ [])

  def validate_dashboard_compatibility(false, _opts), do: :ok

  def validate_dashboard_compatibility(true, opts) do
    remote_control? = Keyword.get_lazy(opts, :remote_control?, &AiurConfig.agent_remote_control?/0)
    routing = Keyword.get_lazy(opts, :routing, &AiurConfig.agent_routing/0)

    sources =
      []
      |> maybe_add_remote_control_source(remote_control?, "agent.remote_control")
      |> maybe_add_remote_control_source(remote_routing?(routing), "agent.routing +remote")

    case sources do
      [] ->
        :ok

      configured_sources ->
        {:error,
         "--no-dashboard cannot be used with Claude Remote Control configured by " <>
           "#{Enum.join(configured_sources, " and ")}; Remote Control lifecycle hooks require " <>
           "Aiur.HttpServer. Remove --no-dashboard or disable the Remote Control setting."}
    end
  end

  defp remote_routing?(routing) when is_map(routing) do
    Enum.any?(routing, fn {_level, value} -> RoutingValue.routing_remote_flag?(value) end)
  end

  defp remote_routing?(_routing), do: false

  defp maybe_add_remote_control_source(sources, true, source), do: sources ++ [source]
  defp maybe_add_remote_control_source(sources, false, _source), do: sources
end
