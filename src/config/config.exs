import Config

config :aiur, :listener_delivery_target, Aiur.Orchestrator.ListenerDeliveryTarget

config :aiur, :github_access_settings_provider, Aiur.GitHub.AccessSettings
config :aiur, :ticket_intake_corpus, Aiur.OverlapReviewer.TicketCorpus

# OTP terminate reports inspect the last message and server state while they
# are translated into Logger events. Bound inspection here so a malformed or
# unexpectedly large GenServer state cannot exhaust the daemon during logging.
config :logger, :translator_inspect_opts,
  limit: 100,
  printable_limit: 4_096,
  width: 120

config :aiur, Aiur.Events.Trace, Aiur.Events.DebugLog

config :aiur, env: config_env()

config :aiur, Aiur.Events.SourcePolicy, Aiur.GitHub.EventSourcePolicy

config :aiur, Aiur.Events.TrustClassifier, Aiur.GitHub.EventTrust
config :aiur, Aiur.Events.Delivery, Aiur.Orchestrator.EventDelivery
config :aiur, Aiur.Events.HistoryStore, Aiur.IssueLog.EventHistorySink
config :aiur, Aiur.Events.InstanceId, Aiur.Identity

config :aiur, :signal,
  alert_sink: Aiur.Alerts,
  wake_status: {Aiur.Executor.WakeHealth, :hint},
  lifecycle_sink: Aiur.RunTelemetry.Lifecycle

config :aiur, :github_poll_owner, Aiur.Orchestrator
config :aiur, :github_quota_recovery_target, Aiur.Orchestrator
config :aiur, :github_activity_recorder, {Aiur.Webhooks, :record_activity}
config :aiur, :github_state_start_recorder, {Aiur.BuildOrder.History, :note_start}

# Sources are named here so the sweep's complete set is readable in one place.
config :aiur, :view_state_sources, [Aiur.BuildOrder.PackStatus]

# The agent sandbox sits below the TUI and the orchestrator, so it reaches both
# through these names instead of referencing them.
config :aiur, :process_reaper_pane_killer, {Aiur.Tmux.Socket, :kill_pane}
config :aiur, :pause_containment_result_target, Aiur.Orchestrator

config :aiur, :agent_environment_contributors, [Aiur.GitHub.AgentEnvironmentContributor]

config :aiur, :turn_sandbox_root_contributors, [
  Aiur.AgentEnvironment.SandboxRoots,
  Aiur.GitHub.Budget.SandboxRoots,
  Aiur.BuildGate.SandboxRoots
]

config :aiur, :tracker_adapters, %{
  "github" => Aiur.GitHub.Tracker,
  "linear" => Aiur.Linear.Tracker,
  "memory" => Aiur.Memory.Tracker
}

config :aiur, :workspace_preflights, %{"github" => Aiur.GitHub.WorkspacePreflight}
# Prewarm historically resolves the GitHub origin even with another issue tracker.
config :aiur, :repo_base_clone_url, {Aiur.GitHub.Tracker, :clone_url, []}
config :aiur, :repo_base_git_token, {Aiur.GitHub.Config, :token, []}
config :aiur, :workspace_git_credential_file, {Aiur.AgentGitHubGuard, :agent_token_path, []}
config :aiur, :repo_ledger_validators, %{asks: {Aiur.Commands, :validate_asks}, findings: {Aiur.Findings, :validate}}
config :aiur, :agent_support_modules, [Aiur.AgentGitHubGuard]

config :aiur, :tracker_fallback_kind, "linear"

config :aiur, :env_startup_checks, [Aiur.Commands]
config :aiur, :keyring_token_fun_module, Aiur.GitHub.Config

config :aiur, :experiment_metric_packs, [Aiur.Experiments.Packs.DeliverySpeed]
config :aiur, :experiment_daemon_events, {Aiur.DaemonLifecycle, :daemon_events, []}

config :aiur, :init_contributions, [Aiur.Voice]

# The default voice provider lives in packages/elixir/voice_elevenlabs. A build
# without that package (AIUR_VOICE_ELEVENLABS=0) cannot load it, so voice is absent.
config :aiur, :voice_provider, Aiur.ElevenLabs

config :aiur, :capability_providers, [
  Aiur.Capabilities.IdentityProvider,
  Aiur.Listener.CapabilityProvider,
  Aiur.Capabilities.MergePolicyProvider,
  Aiur.BuildQueue.CapabilityProvider,
  Aiur.Experiments.CapabilityProvider,
  Aiur.HttpServer.CapabilityProvider,
  Aiur.Orchestrator.CapabilityProvider,
  Aiur.Commands,
  Aiur.Tracker.CapabilityProvider,
  Aiur.Executor.CapabilityProvider,
  Aiur.BuildOrder.CapabilityProvider,
  Aiur.Voice.CapabilityProvider,
  Aiur.VoiceConverse.Host.Capability,
  AiurWeb.StreamdeckCapabilityProvider,
  Aiur.Webhooks.CapabilityProvider,
  Aiur.Claude.RemoteControl.CapabilityProvider,
  Aiur.ProviderMeterProjection.CapabilityProvider,
  Aiur.LiveConversation.CapabilityProvider,
  Aiur.Events.CapabilityProvider
]

config :aiur, :project_identity_source, Aiur.Tracker

config :aiur, :build_queue_claim_probe, Aiur.Orchestrator.BuildQueueClaimProbe

config :aiur, :backend_catalog, Aiur.CodingAgent.ConfigCatalog

# Tracker errors take precedence. Successful tracker checks continue to the harness check.
config :aiur, :config_semantic_checks,
  exclusive: [
    Aiur.Tracker.SemanticCheck.MissingKind,
    Aiur.Tracker.SemanticCheck.UnsupportedKind,
    Aiur.CodingAgent.SemanticCheck.Dispatchable,
    Aiur.Tracker.SemanticCheck.Settings,
    Aiur.Claude.Config.SemanticCheck
  ],
  always: [
    Aiur.Orchestrator.HostedModeCheck,
    Aiur.Config.Schema.TurnSandboxPolicyCheck,
    Aiur.Opencode.Config.SemanticCheck,
    Aiur.Config.CapacityPolicy.TightenCheck
  ]

config :phoenix, :json_library, Jason

config :aiur, AiurWeb.Endpoint,
  adapter: Bandit.PhoenixAdapter,
  url: [host: "localhost"],
  render_errors: [
    formats: [html: AiurWeb.ErrorHTML, json: AiurWeb.ErrorJSON],
    layout: false
  ],
  pubsub_server: Aiur.PubSub,
  live_view: [signing_salt: "aiur-live-view"],
  secret_key_base: String.duplicate("s", 64),
  check_origin: ["http://localhost", "http://127.0.0.1", "http://[::1]"],
  server: false

# Composition: orchestration implements the Commands delivery port, so the
# commands component never references orchestration itself.
config :aiur, :commands_delivery_target, Aiur.Orchestrator.CommandDeliveryTarget

# Composition: the dashboard implements the voice target port, so voice input
# never references the dashboard or Commands itself.
config :aiur, :voice_target_resolver, AiurWeb.OperatorControlCenter.VoiceTargetResolver

# Demo / pre-ticket planning mode: render a Build Order in the spatial dashboard
# straight from a local planning pack (no GitHub issues). Enable at build time
# with AIUR_BUILD_ORDER_DEMO=1. Remove this block + priv/build_orders to delete.
if System.get_env("AIUR_BUILD_ORDER_DEMO") in ~w(1 true) do
  config :aiur, :build_order_data_source, AiurWeb.BuildOrder.PlanningSource
end

if config_env() == :test do
  # #8746: tests drive the no-change cap without waiting out the wall-clock floor.
  config :aiur, :noop_floor_ms, 0
  config :aiur, :dashboard_secret_root, Path.join(System.tmp_dir!(), "aiur-dashboard-secret-tests-#{System.unique_integer([:positive])}")

  config :aiur, AiurWeb.Endpoint,
    url: [host: "www.example.com"],
    allowed_hosts: ["localhost", "127.0.0.1", "[::1]", "www.example.com"]

  # System.tmp_dir!() may be a directory inside an agent checkout. Bound Git's
  # upward discovery there so non-repository test fixtures stay non-repositories.
  # Git still discovers repositories initialized below TMPDIR normally.
  System.put_env("GIT_CEILING_DIRECTORIES", System.tmp_dir!())

  # Install before app boot: accidental tracker/provider calls must never dial
  # public hosts. Tests opt in per request with a fake :plug/:adapter, or
  # adapter: Req.Finch for explicitly tagged live-provider checks.
  config :req, :default_options, adapter: Aiur.TestHTTPGuard

  # Library code must never register real pids/panes into the reaper during
  # unit tests — a draining sweep would kill live host processes. Reaper
  # tests force-enable this against their own dedicated instances.
  config :aiur, :process_reaper_registrations, false

  # Tests manage GITHUB_TOKEN themselves; a boot resolution would cache a nil
  # (no valid token in CI) and shadow the per-test env tokens.
  config :aiur, :resolve_github_token_on_boot, false
  config :aiur, :workspace_github_preflight_enabled, false
  # Webhook tests publish comments on the shared bus; the supervised orchestrator
  # must not turn them into tracker-less comment-rework attempts (#4845).
  config :aiur, :live_orchestrator_comment_topics?, false
  # Every build index test supervises its own. The shared one rereads real providers on
  # bus signals that tests publish and logs into an unrelated capture_log (#5164).
  config :aiur, :build_index?, false
  # Tests run with a per-test mise data dir, where the host's Erlang looks missing.
  config :aiur, :toolchain_preflight_opts, mise: nil
  config :aiur, :github_quota_refresh?, false
  # The label catalogue refreshes hourly against GitHub. The shared test app starts the
  # process so its table exists, but no test may dial for it; cases drive `refresh/1`
  # with an injected request function.
  config :aiur, :label_catalogue_refresh?, false
  # The capacity ledger is machine-wide state; tests that reach it start their own (`:ledger_store`).
  config :aiur, :capacity_ledger_store, nil
  config :aiur, :elevenlabs_quota_refresh?, false
  config :aiur, :github_budget_enabled?, false
  config :aiur, :github_quota_status_override, :available

  # No test may reach a provider's model catalogue over the network. Discovery
  # tests drive `Aiur.ModelDiscovery.refresh/2` with an injected fetcher; the
  # lazy background refresh every other test could trip is off entirely.
  config :aiur, :model_discovery_refresh?, false
  # Nor may a usage read poll OpenRouter's key endpoint; tests inject the request.
  config :aiur, :openrouter_key_poll?, false

  # The shared app process exists only as infrastructure for unit tests. Named
  # Orchestrators that exercise polling start themselves with the production
  # default, but this singleton must not poll across sequential test boundaries.
  config :aiur, :orchestrator_initial_poll?, false

  # Executor recording is unconditional in a real run. The shared test app must
  # not hold the singleton wake inbox and listener, or every case would contend
  # on one VM-wide ledger written before per-test path isolation is applied.
  # Recording cases supervise their own pair against their own state directory.
  config :aiur, :executor_recording?, false

  # An answered decision starts an answer-comment task that outlives its test and
  # calls GitHub inside unrelated tests (#6463, #6579). nil starts no task; tests
  # that verify publishing pass their own :answer_comment_publisher.
  config :aiur, :decision_answer_comment_publisher, nil

  # Durable Executor state resolves to `~/.aiur/repo/<owner>/<repo>/executor` in
  # a real run. A case that touches it without TestSupport's per-test root would
  # otherwise write to the developer's own machine-local state.
  # Configured below with the other per-VM state directories.

  # The shared app's Ad Hoc overlay poller must not reach GitHub across
  # sequential test boundaries; tests that exercise it start their own named
  # instance with an injected request_fun.
  config :aiur, :build_order_adhoc_poll?, false
  # The analytics prewarmer would run Presenter.load against the shared test node at boot.
  config :aiur, :analytics_prewarm?, false
  config :aiur, :build_order_root_import_enabled?, false
  config :aiur, :build_history_backfill_enabled?, false

  # The shared app must not replace the singleton BranchRefStore with real
  # remote refs while tests are exercising it with synthetic refs. Ticker
  # tests start their own paused instances with injected ls_remote functions.
  config :aiur, :ls_remote_ticker_enabled?, false

  # The shared app's BrokerTimeout monitor must not self-poll across sequential
  # test boundaries (its periodic check would read retries recorded by other
  # tests and emit degraded alerts into an unrelated test's isolated ledger).
  # Tests drive `check/1` deterministically on their own instances.
  config :aiur, :broker_timeout_check_interval_ms, 0

  # The shared app's terminal-ticket fact capture must not reach GitHub across
  # sequential test boundaries: other tests queue tickets into it, and its 5 s
  # retry tick sends `POST /graphql` whenever a later test has set a token.
  # Tests that exercise it start their own instance.
  config :aiur, :run_telemetry_facts_capture?, false

  # The shared app's Executor sweep must not read daemon state or enqueue wakes
  # across test boundaries. Tests start their own instance with an interval.
  config :aiur, :executor_sweep_interval_ms, 0

  # Likewise the pack status projection: it reads GitHub and writes status.json
  # beside every discovered pack, so the shared app must stay idle.
  config :aiur, :build_order_pack_status_poll?, false

  # The shared app's LandingWatch, QuarantineLifter and MainWatch read GitHub on a
  # timer and on bus events. With no token they log `landing watcher poll
  # unavailable: :missing_github_token` into unrelated async capture_log calls
  # (#6474). Tests that exercise them start their own named instances.
  config :aiur, :repository_services?, false

  # The shared app never reads the developer's ~/.aiur/machine `projects:`; project-tree tests start their own.
  config :aiur, :projects_enabled?, false

  # Suite-global :log_file isolation. The :aiur app boots BEFORE
  # test/test_helper.exs runs (mix test starts apps first), and
  # Aiur.Events.IdGenerator persists <log_root>/<repo>.event_id during
  # init — so this is the only hook early enough to keep boot-time and
  # non-TestSupport test writes out of the shared <cwd>/log. Per-test
  # overrides (Aiur.TestSupport, subscription_store_test) still win;
  # test_helper.exs verifies this value and removes the directory in
  # after_suite.
  Code.require_file("../test/support/test_log_tmp.exs", __DIR__)
  {test_uid, 0} = System.cmd("id", ["-u"])
  Aiur.TestLogTmp.sweep!(System.tmp_dir!(), test_uid |> String.trim() |> String.to_integer())

  # Isolated HOME/XDG roots must not become fresh tool-download caches per VM.
  System.put_env("MISE_AUTO_INSTALL", "0")
  System.put_env("MISE_OFFLINE", "1")
  System.put_env("npm_config_offline", "true")

  test_log_root = Aiur.TestLogTmp.test_root(System.tmp_dir!(), System.os_time(:millisecond), System.pid())

  # mix starts the application before test_helper. Capture HOME before changing
  # it, then isolate environment-based paths (provider credentials
  # and themes). System.user_home!/0 is cached by the VM, so writers using
  # it also need the explicit application overrides below before any application child can touch the host.
  config :aiur, :test_original_home, System.user_home!()
  config :aiur, :test_state_root, test_log_root
  test_home = Path.join(test_log_root, "home")
  File.mkdir_p!(test_home)
  System.put_env("HOME", test_home)

  for {name, leaf} <- [
        {"AIUR_BG_STATE_DIR", "runtime"},
        {"XDG_CONFIG_HOME", "config"},
        {"XDG_STATE_HOME", "state"},
        {"XDG_DATA_HOME", "data"},
        {"XDG_RUNTIME_DIR", "run"},
        {"CODEX_HOME", "codex"},
        {"GH_CONFIG_DIR", "gh"}
      ] do
    System.put_env(name, Path.join(test_log_root, leaf))
  end

  # These inherited launcher files belong to a live daemon, not this test VM.
  for name <- ~w(AIUR_WORKSPACE_ROOT_FILE AIUR_ALERT_LEDGER_PATH_FILE
                 AIUR_SESSION_TMPFILE AIUR_AGENT_TMPFILE) do
    System.delete_env(name)
  end

  config :aiur, :log_file, Path.join(test_log_root, "aiur.log")
  config :aiur, :executor_state_dir, Path.join(test_log_root, "executor")
  config :aiur, :host_guard_bin_dir, Path.join(test_log_root, "host/bin")
  config :aiur, :repo_base_root, Path.join(test_log_root, "repo")
  config :aiur, :build_gate_dir_override, Path.join(test_log_root, "build-gate")

  # Same isolation rationale as :log_file above: the always-on DecisionStore
  # child (OCC-1) must never resolve into a real Executor's AIUR_BG_STATE_DIR
  # during tests. Per-test overrides (Application.put_env in a test's own
  # setup) still win.
  config :aiur, :decision_state_dir, Path.join(test_log_root, "decisions")
  config :aiur, :github_budget_dir, Path.join(test_log_root, "github-budget")

  # Durable runtime state (event-ID counter, subscriptions, session handles,
  # alert ledger; #2722) survives a restart by design, so it needs the same
  # per-VM isolation. Aiur.TestSupport gives each case its own root.
  config :aiur, :machine_state_dir, Path.join(test_log_root, "machine")
  config :aiur, :runtime_state_dir, Path.join(test_log_root, "runtime-state")
  # Background Codex probes launch relay processes outside a test's lifecycle;
  # tests that cover this behavior opt in explicitly to avoid writing into
  # another case's runtime root.
  config :aiur, :codex_usage_probe_async?, false
  config :aiur, :workspace_ownership_sync_fun, fn -> :ok end

  config :aiur, :server_host_override, "127.0.0.1"
  config :aiur, :server_port_override, 0
  config :aiur, :opencode_bridge_host_override, "127.0.0.1"
  config :aiur, :opencode_bridge_port_override, 0

  # The shared test app's `Aiur.Upgrade` boot task must not reach the npm
  # registry across sequential test boundaries; tests of the check inject a
  # fake transport.
  config :aiur, :upgrade_check_refresh?, false

  # Suite-global :workflow_file_path baseline isolation. The :aiur app boots
  # BEFORE test/test_helper.exs runs, so this config block is the only hook
  # early enough to keep the baseline out of the checked-out repo. Every path
  # the code derives from Path.dirname(workflow_file_path()) — model-usage.json,
  # model-catalog.json, ci-readiness.json, the alerts dir — lands beside the
  # active workflow config, so a baseline pointing at src/test/fixtures/test.yaml
  # dirties the working tree with durable cross-run state (#2134). Copy the
  # fixture into the same per-VM tmp root as :log_file / :decision_state_dir:
  # the fixture stays readable while every derived path resolves outside the
  # checkout. Per-test overrides (Aiur.TestSupport) still win.
  File.mkdir_p!(test_log_root)
  test_workflow_file_path = Path.join(test_log_root, "test.yaml")
  fixture = File.read!(Path.expand("../test/fixtures/test.yaml", __DIR__))
  workspace_root = Path.join(test_log_root, "workspaces")
  File.write!(test_workflow_file_path, String.replace(fixture, "/tmp/aiur-test-workspaces", workspace_root))

  config :aiur, :workflow_file_path, test_workflow_file_path
end
