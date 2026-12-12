defmodule Aiur.BuildOrder.ComponentTest do
  use ExUnit.Case, async: false

  alias Aiur.Application.WorkflowRequest
  alias Aiur.BuildOrder.Component
  alias Aiur.GitHub.AgentBudgetSocket
  alias Aiur.Ownership.Fence
  alias Aiur.Ownership.FenceCommand
  alias Aiur.Ownership.FenceSocket
  alias Aiur.TicketLedger.ReasonLabelRetirement

  @config_keys [
    :build_history_backfill_enabled?,
    :build_order_adhoc_poll?,
    :build_order_pack_status_poll?,
    :build_order_root_import_enabled?,
    :orchestrator_initial_poll?,
    :analytics_prewarm?
  ]
  @metrics_path Path.join(System.tmp_dir!(), "aiur-3319-component-metrics.ndjson")
  @opts [
    interactive_cli?: true,
    headless?: false,
    dashboard?: true,
    tailscale_funnel?: false,
    recording?: true,
    executor_mode?: false,
    ls_remote_ticker?: true,
    build_index?: true,
    repository_services?: true
  ]

  # Conversation journals now precede producers, with the resolver bound immediately after Exchange.
  # Future regression guard: captured before extraction at d7fad40553019032df0a50354e1a9b559dd7540b, including options.
  @foreground [
    Aiur.Webhooks.ModeTable,
    Aiur.Capabilities.Table,
    Aiur.Opencode.ActiveTurns,
    Aiur.Accounts.UsageReadings,
    {Aiur.PubSub.Boot, [name: Aiur.PubSub]},
    Aiur.AgentPubSub.FleetRefresh,
    {Registry, [keys: :unique, name: Aiur.IssueLog.Registry]},
    {Registry, [keys: :unique, name: Aiur.ProjectRegistry]},
    {Registry, [keys: :unique, name: Aiur.Opencode.PaneRegistry]},
    {Registry, [keys: :duplicate, name: Aiur.Opencode.SessionWriterRegistry.Registry]},
    {Registry, [keys: :unique, name: Aiur.Opencode.SlotRegistry.Registry]},
    {DynamicSupervisor, [strategy: :one_for_one, name: Aiur.IssueLog.Supervisor]},
    Aiur.ProcessReaper,
    Aiur.PauseContainment,
    Aiur.AgentResourceGuard,
    Aiur.AgentProcessLog,
    Aiur.SaturationSentinel,
    Aiur.BuildGateHoldMonitor,
    Aiur.AppServer.ToolCallLedger,
    Aiur.Workspace.Ownership.Store,
    {Registry, [keys: :unique, name: Aiur.Workspace.Ownership.Registry]},
    Aiur.Workspace.Ownership.Reconciler,
    {Task.Supervisor, [name: Aiur.TaskSupervisor]},
    AiurWeb.Streamdeck.Deck.SettingsSnapshot,
    Aiur.AlertFeed.Backfill,
    Aiur.CoordinationTasks,
    Aiur.DecisionDispatchTasks,
    Aiur.WorkflowStore,
    Aiur.RepoBase,
    Aiur.GitHub.AppTokenRefresher.child_spec([]),
    Aiur.GitHub.CredentialHeadroom.child_spec([]),
    Aiur.GitHub.ReadCache.child_spec([]),
    Aiur.GitHub.Quota.child_spec([]),
    Aiur.GitHub.BrokerTimeout.child_spec([]),
    Aiur.GitHub.HoldPressure,
    Aiur.GitHub.BudgetBroker.child_spec([]),
    :voice_children,
    {Aiur.BuildOrder.TicketDetailCoordinator, [runtime_config?: true]},
    {Aiur.BuildOrder.GraphProjection, [runtime_config?: true]},
    {Aiur.Events.IdGenerator,
     [
       floor_files: &Aiur.IdFloorSources.floor_files/0,
       legacy_counter_files: &Aiur.IdFloorSources.legacy_counter_files/0
     ]},
    Aiur.Conversation.HeadTable,
    {Registry, [keys: :unique, name: Aiur.Conversation.Registry]},
    {DynamicSupervisor, [strategy: :one_for_one, name: Aiur.Conversation.JournalSupervisor]},
    {Aiur.Events.Exchange, [name: Aiur.Events.Exchange]},
    Aiur.Conversation.ResolverSupervisor,
    Aiur.PostDeployChecklist,
    Aiur.Events.BranchRefStore,
    Aiur.GitHub.OpenIssueSnapshot,
    Aiur.GitHub.ResourceStore.child_spec([]),
    Aiur.GitHub.AgentCacheBridge.child_spec([]),
    Aiur.RunTelemetry.Supervisor,
    Aiur.Events.Publisher,
    Aiur.Capabilities.Monitor,
    {Aiur.Webhooks.ModeRegistry, projects: []},
    Aiur.Webhooks.Relay,
    Aiur.ProviderAccountGeneration,
    Aiur.ProviderMeters.Store,
    Aiur.ProviderMeters.HostObservations,
    Aiur.ProviderMeterProjection,
    Aiur.Usage.Alerts,
    Aiur.ProviderMeterRefresh,
    Aiur.UsageLedger,
    Aiur.UsageCompaction.Coordinator,
    Aiur.UsageAggregate.Store,
    Aiur.Signal.StoreOutage,
    Aiur.DecisionStore.ReadModel,
    {Aiur.DecisionStore, [name: Aiur.DecisionStore, premise_notifier: &Aiur.Application.Children.premise_notifier/1]},
    {Aiur.DecisionMetrics.Writer, [path: @metrics_path]},
    Aiur.DecisionMetrics,
    Aiur.RecentMergeStore,
    {Aiur.StartTrigger.ProgressStore,
     [
       seed: &Aiur.CIApprovalStore.load/0,
       reader: &Aiur.GitHub.BlockerProgress.approval/2,
       identity: &Aiur.GitHub.BlockerProgress.identity/1,
       repo: &Aiur.GitHub.Config.repo/0
     ]},
    Aiur.Webhooks.DeliveryLog,
    Aiur.GitHub.CodeOwners,
    Aiur.GitHub.LabelCatalogue,
    Aiur.FileSnapshotCache,
    {Registry, [keys: :unique, name: Aiur.Events.SubscriptionStoreRegistry]},
    {Aiur.Events.SubscriptionStoreSupervisor, [name: Aiur.Events.subscription_store_supervisor()]},
    {Aiur.DecisionAttention, owner_lookup: &Aiur.Orchestrator.has_live_owner?/1},
    Aiur.OperatorWaitLog,
    Aiur.Orchestrator.OptimisticLedger,
    Aiur.Capacity.LedgerStore,
    Aiur.Orchestrator.TrackedSet,
    Aiur.Orchestrator.Dispatcher.RebaseRework.Marks,
    Aiur.Orchestrator.SnapshotCache,
    Aiur.Orchestrator.SnapshotStore,
    Aiur.Orchestrator.SnapshotPublisher,
    Aiur.CurrentRunMembership.Store,
    Aiur.LiveConversation,
    Aiur.ProgressRetention,
    Aiur.ControlCall.ReplayStore,
    Aiur.TicketActivity,
    Aiur.Claude.Telemetry,
    Aiur.BuildOrder.History,
    Aiur.BuildOrder.History.Feeder,
    {Aiur.BuildOrder.History.Backfill, [enabled?: true]},
    Aiur.BuildOrder.Features,
    {Aiur.BuildOrder.TicketHistoryProvider, [runtime_config?: true]},
    {Aiur.BuildOrder.AdHocSource, [poll_on_start: true]},
    {Aiur.BuildOrder.PackStatus, [poll_on_start: true]},
    {Aiur.OpenTicketSource, [poll_on_start: true]},
    :reason_label_retirement,
    {Aiur.GitHub.ViewStateSweep, [sources: [Aiur.BuildOrder.PackStatus]]},
    Aiur.Orchestrator.SpendCap.Store,
    Aiur.Intent.Hlc,
    Aiur.Intent.Store,
    %{
      id: Aiur.Orchestrator.QueueShare,
      start: {Aiur.Gateway.Capacity, :start_link, [[name: Aiur.Orchestrator.QueueShare, private_table: true, projects: %{}, ceiling: nil]]}
    },
    Aiur.OverlapReviewer,
    Aiur.OverlapReviewer.Live,
    Aiur.GitHub.Listeners,
    {Aiur.Orchestrator, [name: Aiur.Orchestrator, initial_poll?: true]},
    Aiur.BuildQueue.Server,
    Aiur.Commands.Routing,
    Aiur.DecisionExpiry,
    Aiur.CurrentRunMembership.Reconciler,
    {Aiur.CurrentRunProjections, [idle_without_subscribers?: true]},
    Aiur.Events.LsRemoteTicker,
    Aiur.PRLifecycle.HealthScanner,
    Aiur.PRLifecycle.ReworkRequeue,
    Aiur.ProgressCheckin.Worker,
    Aiur.Executor.TakeoverAlert.Store,
    Aiur.Executor.TakeoverAlert.Monitor,
    Aiur.DaemonHeartbeatWriter,
    Aiur.Logs.Retention,
    Aiur.Executor.Claims,
    Aiur.ExecutorWakeInbox,
    {Aiur.ExecutorListener, feature_lookup: &Component.feature_and_epic/1},
    AiurWeb.ControlCenterCache,
    AiurWeb.FinancialData.Supervisor,
    {Aiur.HttpServer, dashboard_pages?: true},
    Aiur.Opencode.TokenRegistry,
    Aiur.Opencode.PaneSupervisor,
    Aiur.Opencode.SessionSupervisor,
    Aiur.Opencode.BridgeSupervisor,
    Aiur.AllowedContributors,
    Aiur.BuildProgress,
    Aiur.BuildOrder.ProgressObserver,
    Aiur.BuildOrder.EpicOverrides,
    {Aiur.BuildOrder.Features.RootImport, [enabled?: true]},
    {Aiur.Tmux, [name: Aiur.Tmux]},
    {Aiur.PaneManager, [name: Aiur.PaneManager]},
    Aiur.Opencode.PrewarmSupervisor,
    Aiur.AgentList.App,
    Aiur.AgentList.Input,
    Aiur.LauncherWatchdog,
    Aiur.BackgroundCpu,
    Aiur.PRLifecycle.HeadVerdictRouter,
    Aiur.MemoryWatchdog,
    Aiur.DiskWatchdog,
    Aiur.Retention.Runner,
    Aiur.Experiments.Store,
    Aiur.Experiments.Capture,
    Aiur.Experiments.Checkpointer,
    Aiur.Experiments.StatsRunner,
    {Aiur.Experiments.Auto, [recording?: true, feature_opts: [recent_merges: &Aiur.RecentMergeStore.list/0]]},
    Aiur.BuildOrder.Features.LabelProjection,
    Aiur.ExecutorSweep,
    Aiur.Experiments.Auto.Notifier,
    Aiur.Experiments.Auto.WindowManager,
    Aiur.Experiments.Analyst,
    Aiur.Experiments.AnalystTrigger,
    Aiur.RunTelemetry.RetainedCache,
    Aiur.MainLineBuild.Cache,
    {AiurWeb.OperatorControlCenter.Analytics.Prewarmer, prewarm_on_start: true},
    Aiur.BuildOrder.TicketTimelineCache,
    {Aiur.Gateway.Liveness, source: :hello, hello_fun: &Aiur.Gateway.Discovery.fetch_hello/1},
    {DynamicSupervisor, [strategy: :one_for_one, name: Aiur.Instance.GlobalServices]},
    {Aiur.Instance.RepositoryLeader, [role: "primary", services: [Aiur.LandingWatch, Aiur.LandingWatch.QuarantineLifter], supervisor: Aiur.Instance.GlobalServices]},
    Aiur.Netlify.Usage,
    Aiur.Usage.GasLedger,
    AiurWeb.DashboardAuth.ChallengeStore,
    AiurWeb.DashboardAuthRateLimit.Store,
    Aiur.BuildOrder.Estimates,
    AiurWeb.Build.IndexSupervisor
  ]

  setup do
    keys = @config_keys ++ [:open_ticket_poll?, :decision_metrics_path]
    previous = Enum.map(keys, &{&1, Application.fetch_env(:aiur, &1)})
    Enum.each(@config_keys, &Application.put_env(:aiur, &1, true))
    Application.delete_env(:aiur, :open_ticket_poll?)
    Application.put_env(:aiur, :decision_metrics_path, @metrics_path)

    on_exit(fn ->
      Enum.each(previous, fn
        {key, {:ok, value}} -> Application.put_env(:aiur, key, value)
        {key, :error} -> Application.delete_env(:aiur, key)
      end)
    end)
  end

  test "future regression guard: full application child specs retain their order and options" do
    {early, final} = Enum.split_while(@foreground, &(&1 != AiurWeb.DashboardAuth.ChallengeStore))
    assert {:ok, voice_config} = Aiur.VoiceConversation.config()
    specs = Aiur.Application.child_specs(@opts)

    assert %{start: {Aiur.Gateway.Capacity, :start_link, [share_opts]}} =
             Enum.find(specs, &match?(%{id: Aiur.Orchestrator.QueueShare}, &1))

    peer_refresh = Keyword.fetch!(share_opts, :peer_refresh)
    assert is_function(peer_refresh, 0)

    # Start this independent observer before the dashboard and optional
    # backfill/Executor tails, whose final child positions are pinned.
    expected =
      early ++
        [
          {Registry, keys: :unique, name: Aiur.VoiceConverse.Host.AgentChannel.Registry},
          Aiur.VoiceConverse.Host.Telemetry,
          {VoiceConverse, voice_config}
        ] ++
        [
          {Aiur.Toolchain, probe_on_start: Application.get_env(:aiur, :orchestrator_initial_poll?, true)},
          Aiur.Workspace.Trash.Sweeper
        ] ++
        final ++
        [
          Aiur.BuildOrder.History.LabelBackfill,
          Aiur.Executor.Session,
          Aiur.Executor.SessionIngest,
          Aiur.Executor.BackgroundAgents,
          {DynamicSupervisor, name: Aiur.Executor.TranscriptSupervisor, strategy: :one_for_one},
          Aiur.Executor.TranscriptIngest,
          Aiur.Executor.HarnessState,
          Aiur.ControlCLI.PendingCommands,
          Aiur.Orchestrator.UnresponsiveWatchdog,
          Aiur.Executor.WakeHealth,
          {Aiur.WorkflowEngine, request_time: &WorkflowRequest.time/2},
          Aiur.Orchestrator.OperatorHoldSweep,
          Aiur.Gateway.PlacementCache,
          Aiur.LocalMergeQueue,
          Aiur.TicketLedger.Monitor,
          Aiur.Gateway.SnapshotCache,
          Aiur.AgentRunner.LastHandoffError,
          Aiur.LandingWatch.BaseConflictNotice,
          Aiur.Orchestrator.ConvergenceGuard
        ]

    fence_socket =
      Supervisor.child_spec(
        {AgentBudgetSocket, name: FenceSocket, socket_path: AgentBudgetSocket.fence_socket_path(), command_fun: &FenceCommand.serve/1},
        id: FenceSocket
      )

    expected =
      Enum.flat_map(expected, fn
        :voice_children ->
          Aiur.Voice.child_specs()

        :reason_label_retirement ->
          [ReasonLabelRetirement.primary_child(&Aiur.OpenTicketSource.subscribe/0, &Aiur.OpenTicketSource.snapshot/0)]

        Aiur.BuildOrder.Estimates ->
          [Fence, fence_socket, Aiur.BuildOrder.Estimates]

        %{id: Aiur.Orchestrator.QueueShare, start: {module, :start_link, [opts]}} = child ->
          [%{child | start: {module, :start_link, [opts ++ [peer_refresh: peer_refresh]]}}]

        child ->
          [child]
      end)

    assert specs == expected

    without_dashboard =
      expected
      |> Enum.reject(
        &(&1 in [
            AiurWeb.ControlCenterCache,
            Aiur.RunTelemetry.RetainedCache,
            Aiur.MainLineBuild.Cache,
            {AiurWeb.OperatorControlCenter.Analytics.Prewarmer, prewarm_on_start: true},
            Aiur.BuildOrder.TicketTimelineCache,
            AiurWeb.FinancialData.Supervisor,
            AiurWeb.DashboardAuth.ChallengeStore,
            AiurWeb.DashboardAuthRateLimit.Store,
            AiurWeb.Build.IndexSupervisor,
            {Aiur.HttpServer, dashboard_pages?: true}
          ])
      )

    assert Aiur.Application.child_specs(Keyword.put(@opts, :dashboard?, false)) ==
             without_dashboard
  end

  test "component specs retain configured polling and import switches" do
    Enum.each(@config_keys, &Application.put_env(:aiur, &1, false))

    assert Component.child_specs(:history, []) == [
             Aiur.BuildOrder.History,
             Aiur.BuildOrder.History.Feeder,
             {Aiur.BuildOrder.History.Backfill, enabled?: false},
             Aiur.BuildOrder.Features
           ]

    assert Component.child_specs(:late, []) == [
             {Aiur.BuildOrder.AdHocSource, poll_on_start: false},
             {Aiur.BuildOrder.PackStatus, poll_on_start: false}
           ]

    assert Component.child_specs(:final, []) == [
             Aiur.BuildOrder.EpicOverrides,
             {Aiur.BuildOrder.Features.RootImport, enabled?: false}
           ]
  end

  test "application composition names only the declared build-order facade" do
    source = File.read!(Path.expand("../../../lib/aiur/application/children.ex", __DIR__))
    assert Regex.scan(~r/Aiur\.BuildOrder\.[A-Za-z.]+/, source) == [["Aiur.BuildOrder.Component"]]
    assert source =~ "Aiur.TicketContext.child_specs(:early, opts)"
    assert source =~ "Aiur.TicketContext.child_specs(:late, opts)"
  end
end
