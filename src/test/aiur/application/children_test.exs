defmodule Aiur.Application.ChildrenTest do
  use ExUnit.Case, async: false

  alias Aiur.Application, as: AiurApp
  alias Aiur.Application.Children
  alias Aiur.Executor.StatePaths

  describe "child_specs/1 run-shape gating" do
    test "IdGenerator child spec supplies the application-owned floor sources" do
      for shape <- [[interactive_cli?: true, headless?: false, dashboard?: true], [interactive_cli?: false, headless?: true, dashboard?: false]] do
        child =
          shape
          |> AiurApp.child_specs()
          |> Enum.find(fn
            {Aiur.Events.IdGenerator, _opts} -> true
            Aiur.Events.IdGenerator -> true
            _ -> false
          end)
          |> Supervisor.child_spec([])

        assert child.id == Aiur.Events.IdGenerator
        assert {Aiur.Events.IdGenerator, :start_link, [opts]} = child.start
        assert Keyword.fetch!(opts, :floor_files).() == [StatePaths.journal_path()]
        assert Keyword.fetch!(opts, :legacy_counter_files) == (&Aiur.IdFloorSources.legacy_counter_files/0)
      end
    end

    @terminal_only [
      Aiur.Tmux,
      Aiur.PaneManager,
      Aiur.Opencode.PrewarmSupervisor,
      Aiur.AgentList.App,
      Aiur.AgentList.Input,
      Aiur.LauncherWatchdog,
      Aiur.Opencode.PaneSupervisor
    ]

    @dashboard [
      AiurWeb.ControlCenterCache,
      AiurWeb.FinancialData.Supervisor,
      Aiur.HttpServer
    ]
    @always [
      Aiur.Orchestrator.TrackedSet,
      Aiur.Orchestrator.Dispatcher.RebaseRework.Marks,
      Aiur.Orchestrator,
      Aiur.ProcessReaper,
      Aiur.PauseContainment,
      Aiur.AgentResourceGuard,
      Aiur.CoordinationTasks,
      Aiur.DecisionDispatchTasks,
      Aiur.BuildOrder.TicketDetailCoordinator,
      Aiur.BuildOrder.GraphProjection,
      Aiur.AppServer.ToolCallLedger,
      Aiur.ProviderAccountGeneration,
      Aiur.ProviderMeters.Store,
      Aiur.UsageLedger,
      Aiur.UsageAggregate.Store,
      Aiur.DecisionMetrics.Writer,
      Aiur.DecisionMetrics,
      Aiur.GitHub.CodeOwners,
      Aiur.GitHub.HoldPressure,
      Aiur.RecentMergeStore,
      Aiur.CurrentRunMembership.Store,
      Aiur.CurrentRunMembership.Reconciler,
      Aiur.CurrentRunProjections,
      Aiur.ProgressRetention,
      Aiur.TicketActivity,
      Aiur.Claude.Telemetry,
      Aiur.BuildOrder.TicketHistoryProvider,
      Aiur.DaemonHeartbeatWriter,
      Aiur.ExecutorSweep,
      Aiur.Opencode.SessionSupervisor,
      Aiur.Opencode.BridgeSupervisor,
      Aiur.Opencode.TokenRegistry
    ]

    defp modules(specs) do
      Enum.map(specs, fn
        mod when is_atom(mod) -> mod
        {mod, _opts} -> mod
        %{id: id} -> id
      end)
    end

    defp global_service_supervisor?(specs) do
      Enum.any?(specs, fn
        {DynamicSupervisor, opts} -> Keyword.get(opts, :name) == Aiur.Instance.GlobalServices
        _ -> false
      end)
    end

    test "daemon heartbeat writer is supervised in interactive and headless run shapes" do
      for opts <- [
            [interactive_cli?: true, headless?: false, dashboard?: true],
            [interactive_cli?: false, headless?: true, dashboard?: false]
          ] do
        assert Aiur.DaemonHeartbeatWriter in modules(AiurApp.child_specs(opts))
      end
    end

    test "secondary instance delegates repository global services to the lease owner" do
      mods = modules(AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: false, instance_role: "secondary", github_tracker?: true, main_watch_enabled?: true))

      for child <- [Aiur.LandingWatch, Aiur.LandingWatch.QuarantineLifter, Aiur.MainWatch], do: refute(child in mods)
      assert Aiur.Instance.RepositoryLeader in mods
      assert global_service_supervisor?(AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: false, instance_role: "secondary", github_tracker?: true, main_watch_enabled?: true))
      assert Aiur.Orchestrator in mods
      assert Aiur.PRLifecycle.HealthScanner in mods
    end

    test "repository services default on when the switch is not configured" do
      previous = Application.fetch_env(:aiur, :repository_services?)
      Application.delete_env(:aiur, :repository_services?)

      try do
        specs = AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: false, instance_role: "primary", github_tracker?: true, main_watch_enabled?: true)
        {Aiur.Instance.RepositoryLeader, leader_opts} = Enum.find(specs, &match?({Aiur.Instance.RepositoryLeader, _}, &1))

        assert Keyword.fetch!(leader_opts, :services) == [Aiur.LandingWatch, Aiur.LandingWatch.QuarantineLifter, Aiur.MainWatch]
      after
        with {:ok, value} <- previous, do: Application.put_env(:aiur, :repository_services?, value)
      end
    end

    test "primary instance gives repository global services to the dynamic leader supervisor" do
      mods = modules(AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: false, instance_role: "primary", github_tracker?: true, main_watch_enabled?: true))

      for child <- [Aiur.LandingWatch, Aiur.LandingWatch.QuarantineLifter, Aiur.MainWatch], do: refute(child in mods)
      assert Aiur.Instance.RepositoryLeader in mods
      assert global_service_supervisor?(AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: false, instance_role: "primary", github_tracker?: true, main_watch_enabled?: true))
    end

    test "interactive run starts the full UI stack" do
      mods = modules(AiurApp.child_specs(interactive_cli?: true, headless?: false, dashboard?: true))

      for child <- @terminal_only ++ @dashboard ++ @always, do: assert(child in mods, "expected #{inspect(child)}")
    end

    test "headless no-dashboard run keeps the lean background shape" do
      mods = modules(AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: false))

      for child <- @terminal_only ++ @dashboard, do: refute(child in mods, "lean background should skip #{inspect(child)}")
      for child <- @always, do: assert(child in mods, "headless still needs #{inspect(child)}")
    end

    test "a headless GitHub run bootstraps the sweep's ticket source" do
      specs = AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: false, github_tracker?: true, repository_services?: true)
      assert {Aiur.OpenTicketSource, [poll_on_start: true]} in specs
    end

    test "agent budget socket is supervised only with a shared lease store" do
      previous_config = Application.fetch_env(:aiur, :lease_database_url)
      previous_env = System.get_env("AIUR_LEASE_DATABASE_URL")
      Application.delete_env(:aiur, :lease_database_url)
      System.delete_env("AIUR_LEASE_DATABASE_URL")

      on_exit(fn ->
        restore_config(:lease_database_url, previous_config)
        restore_system_env("AIUR_LEASE_DATABASE_URL", previous_env)
      end)

      opts = [interactive_cli?: false, headless?: true, dashboard?: false]
      refute Aiur.GitHub.AgentBudgetSocket in modules(AiurApp.child_specs(opts))

      Application.put_env(:aiur, :lease_database_url, "postgres://shared-store/aiur")
      assert Aiur.GitHub.AgentBudgetSocket in modules(AiurApp.child_specs(opts))
    end

    defp restore_config(key, {:ok, value}), do: Application.put_env(:aiur, key, value)
    defp restore_config(key, :error), do: Application.delete_env(:aiur, key)

    defp restore_system_env(key, nil), do: System.delete_env(key)
    defp restore_system_env(key, value), do: System.put_env(key, value)

    test "headless dashboard run starts the HTTP server without terminal pane services" do
      mods = modules(AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: true))

      assert Aiur.HttpServer in mods
      refute Aiur.PaneManager in mods
      refute Aiur.AgentList.App in mods
    end

    test "headless boots measurably fewer children than interactive" do
      interactive = AiurApp.child_specs(interactive_cli?: true, headless?: false, dashboard?: true)
      headless = AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: true)

      assert length(headless) < length(interactive)
    end

    test "export enabled without a webhook starts only the Exporter and isolates Delivery from the Orchestrator" do
      previous = Application.get_env(:aiur, :workflow_file_path)
      dir = Aiur.TestSupport.tmp_root!("journal-only-children")
      File.mkdir_p!(dir)
      path = Path.join(dir, "config")

      File.write!(path, """
      tracker:
        kind: memory
      events:
        export:
          enabled: true
      """)

      Aiur.Workflow.set_workflow_file_path(path)

      on_exit(fn ->
        if is_nil(previous), do: Aiur.Workflow.clear_workflow_file_path(), else: Aiur.Workflow.set_workflow_file_path(previous)
        Aiur.TestCleanup.rm_rf!(dir)
      end)

      opts = [interactive_cli?: false, headless?: true, dashboard?: false]
      journal_only = modules(AiurApp.child_specs(opts))

      assert Aiur.Events.Export.Exporter in journal_only
      refute Aiur.Events.Outbound.Delivery in journal_only

      File.write!(path, """
      tracker:
        kind: memory
      events:
        export:
          enabled: true
          webhook_url: https://consumer.example.com/webhooks/aiur
      """)

      assert :ok = Aiur.WorkflowStore.force_reload()

      enabled_specs = AiurApp.child_specs(opts)
      enabled = modules(enabled_specs)

      assert Aiur.Events.Export.Exporter in enabled
      assert Aiur.Events.Outbound.Delivery in enabled

      {Aiur.Events.Outbound.Delivery, delivery_opts} =
        Enum.find(enabled_specs, &match?({Aiur.Events.Outbound.Delivery, _opts}, &1))

      assert Keyword.fetch!(delivery_opts, :alert_fun) == (&Aiur.Alerts.emit_system/2)

      assert Enum.find_index(enabled, &(&1 == Aiur.Orchestrator)) <
               Enum.find_index(enabled, &(&1 == Aiur.Events.Export.Exporter))

      assert Enum.find_index(enabled, &(&1 == Aiur.Events.Export.Exporter)) <
               Enum.find_index(enabled, &(&1 == Aiur.Events.Outbound.Delivery))
    end

    test "Tailscale Funnel reconciliation is opt-in and starts after the dashboard" do
      default = AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: true)
      refute Aiur.TailscaleFunnel in modules(default)

      enabled =
        AiurApp.child_specs(
          interactive_cli?: false,
          headless?: true,
          dashboard?: true,
          tailscale_funnel?: true
        )

      enabled_modules = modules(enabled)

      dashboard_index = Enum.find_index(enabled_modules, &(&1 == Aiur.HttpServer))
      funnel_index = Enum.find_index(enabled_modules, &(&1 == Aiur.TailscaleFunnel))

      assert is_integer(dashboard_index)
      assert is_integer(funnel_index)
      assert dashboard_index < funnel_index

      without_dashboard =
        AiurApp.child_specs(
          interactive_cli?: false,
          headless?: true,
          dashboard?: false,
          tailscale_funnel?: true
        )

      refute Aiur.TailscaleFunnel in modules(without_dashboard)
    end

    test "Executor recording is armed on every run, with or without --executor" do
      plain =
        modules(
          AiurApp.child_specs(
            interactive_cli?: false,
            headless?: true,
            dashboard?: false,
            executor_mode?: false,
            recording?: true
          )
        )

      assert Aiur.ExecutorListener in plain, "a run without --executor must still record its wake stream"
      assert Aiur.ExecutorWakeInbox in plain, "a run without --executor must still record its wake stream"
      assert Aiur.Executor.Claims in plain, "consumption is a claim, so the claim store is always present"
      refute Aiur.Executor.Principal in plain, "a run without --executor must not register Executor authority"

      executor =
        modules(
          AiurApp.child_specs(
            interactive_cli?: false,
            headless?: true,
            dashboard?: false,
            executor_mode?: true,
            recording?: true
          )
        )

      assert Aiur.ExecutorListener in executor
      assert Aiur.ExecutorWakeInbox in executor
      assert Aiur.Executor.Claims in executor
      assert Aiur.Executor.Principal in executor, "an --executor run must register its principal claim"
    end

    test "headless run starts the dashboard by default without reviving panes" do
      mods = modules(AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: true))

      for child <- @dashboard, do: assert(child in mods, "background should start #{inspect(child)}")
      for child <- @terminal_only, do: refute(child in mods, "headless should skip #{inspect(child)}")
    end

    test "foreground no-dashboard run keeps terminal UI without an HTTP listener" do
      mods = modules(AiurApp.child_specs(interactive_cli?: true, headless?: false, dashboard?: false))

      for child <- @terminal_only, do: assert(child in mods, "foreground should start #{inspect(child)}")
      for child <- @dashboard, do: refute(child in mods, "no-dashboard should skip #{inspect(child)}")
    end

    test "ProcessReaper and PauseContainment start before Task.Supervisor in both shapes" do
      # Load-bearing ordering: children stop in reverse, so the reaper must
      # outlive the runner tasks/ports it sweeps in its terminate/2 backstop.
      # The headless gating must not disturb this.
      for opts <- [
            [interactive_cli?: true, headless?: false, dashboard?: true],
            [interactive_cli?: false, headless?: true, dashboard?: false]
          ] do
        mods = modules(AiurApp.child_specs(opts))
        reaper = Enum.find_index(mods, &(&1 == Aiur.ProcessReaper))
        containment = Enum.find_index(mods, &(&1 == Aiur.PauseContainment))
        task_sup = Enum.find_index(mods, &(&1 == Task.Supervisor))
        assert reaper < task_sup, "ProcessReaper must precede Task.Supervisor for #{inspect(opts)}"
        assert containment < task_sup, "PauseContainment must precede Task.Supervisor for #{inspect(opts)}"
      end
    end

    test "decision dispatch coordinator starts after its task supervisor and before DecisionStore" do
      for opts <- [
            [interactive_cli?: true, headless?: false, dashboard?: true],
            [interactive_cli?: false, headless?: true, dashboard?: false]
          ] do
        mods = modules(AiurApp.child_specs(opts))
        task_supervisor = Enum.find_index(mods, &(&1 == Task.Supervisor))
        dispatch_tasks = Enum.find_index(mods, &(&1 == Aiur.DecisionDispatchTasks))
        decision_store = Enum.find_index(mods, &(&1 == Aiur.DecisionStore))

        assert task_supervisor < dispatch_tasks
        assert dispatch_tasks < decision_store
      end
    end

    test "ticket history starts after its activity and configured-detail authorities" do
      modules =
        AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: false)
        |> modules()

      detail = Enum.find_index(modules, &(&1 == Aiur.BuildOrder.TicketDetailCoordinator))
      activity = Enum.find_index(modules, &(&1 == Aiur.TicketActivity))
      history = Enum.find_index(modules, &(&1 == Aiur.BuildOrder.TicketHistoryProvider))
      orchestrator = Enum.find_index(modules, &(&1 == Aiur.Orchestrator))

      assert detail < history
      assert activity < history
      assert history < orchestrator
    end

    test "ticket-detail cache starts after its task and workflow dependencies" do
      for opts <- [
            [interactive_cli?: true, headless?: false, dashboard?: true],
            [interactive_cli?: false, headless?: true, dashboard?: false]
          ] do
        mods = modules(AiurApp.child_specs(opts))
        task_supervisor = Enum.find_index(mods, &(&1 == Task.Supervisor))
        workflow_store = Enum.find_index(mods, &(&1 == Aiur.WorkflowStore))
        detail_cache = Enum.find_index(mods, &(&1 == Aiur.BuildOrder.TicketDetailCoordinator))

        assert task_supervisor < detail_cache, "Task.Supervisor must precede ticket detail cache for #{inspect(opts)}"
        assert workflow_store < detail_cache, "WorkflowStore must precede ticket detail cache for #{inspect(opts)}"
      end
    end

    test "graph projection starts after its task and workflow dependencies" do
      for opts <- [
            [interactive_cli?: true, headless?: false, dashboard?: true],
            [interactive_cli?: false, headless?: true, dashboard?: false]
          ] do
        mods = modules(AiurApp.child_specs(opts))
        task_supervisor = Enum.find_index(mods, &(&1 == Task.Supervisor))
        workflow_store = Enum.find_index(mods, &(&1 == Aiur.WorkflowStore))
        projection = Enum.find_index(mods, &(&1 == Aiur.BuildOrder.GraphProjection))

        assert task_supervisor < projection, "Task.Supervisor must precede graph projection for #{inspect(opts)}"
        assert workflow_store < projection, "WorkflowStore must precede graph projection for #{inspect(opts)}"
      end
    end

    test "durable workspace ownership reconciles before runner tasks" do
      for opts <- [
            [interactive_cli?: true, headless?: false, dashboard?: true],
            [interactive_cli?: false, headless?: true, dashboard?: false]
          ] do
        specs = AiurApp.child_specs(opts)
        task_supervisor = Enum.find_index(specs, &match?({Task.Supervisor, _}, &1))

        ownership_registry =
          Enum.find_index(specs, fn
            {Registry, registry_opts} -> Keyword.get(registry_opts, :name) == Aiur.Workspace.Ownership.Registry
            _other -> false
          end)

        ownership_store = Enum.find_index(specs, &(&1 == Aiur.Workspace.Ownership.Store))
        ownership_reconciler = Enum.find_index(specs, &(&1 == Aiur.Workspace.Ownership.Reconciler))

        assert ownership_store < ownership_registry
        assert ownership_registry < ownership_reconciler
        assert ownership_reconciler < task_supervisor
      end
    end

    test "TrackedSet owner starts before Orchestrator in both shapes" do
      for opts <- [
            [interactive_cli?: true, headless?: false, dashboard?: true],
            [interactive_cli?: false, headless?: true, dashboard?: false]
          ] do
        mods = modules(AiurApp.child_specs(opts))
        tracked_set = Enum.find_index(mods, &(&1 == Aiur.Orchestrator.TrackedSet))
        orchestrator = Enum.find_index(mods, &(&1 == Aiur.Orchestrator))
        assert tracked_set < orchestrator, "TrackedSet must precede Orchestrator for #{inspect(opts)}"
      end
    end

    test "GitHub quota authority starts before the orchestrator in every run shape" do
      for opts <- [
            [interactive_cli?: true, headless?: false, dashboard?: true],
            [interactive_cli?: false, headless?: true, dashboard?: false]
          ] do
        mods = modules(AiurApp.child_specs(opts))
        quota = Enum.find_index(mods, &(&1 == Aiur.GitHub.Quota))
        orchestrator = Enum.find_index(mods, &(&1 == Aiur.Orchestrator))
        assert quota < orchestrator
      end
    end

    test "the shared test orchestrator starts without a poll cycle" do
      specs = AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: false)

      assert {Aiur.Orchestrator, name: Aiur.Orchestrator, initial_poll?: false} in specs
    end

    test "singleton runtime services are explicitly named by their child specs" do
      specs = AiurApp.child_specs(interactive_cli?: true, headless?: false, dashboard?: false)

      assert {Aiur.Tmux, name: Aiur.Tmux} in specs
      assert {Aiur.PaneManager, name: Aiur.PaneManager} in specs
      assert {Aiur.Events.Exchange, name: Aiur.Events.Exchange} in specs
      assert {Aiur.DecisionStore, name: Aiur.DecisionStore, premise_notifier: &Children.premise_notifier/1} in specs
      assert {Aiur.Orchestrator, name: Aiur.Orchestrator, initial_poll?: false} in specs
    end

    test "the shared test application does not start the remote ref ticker" do
      ticker_enabled? = Application.fetch_env!(:aiur, :ls_remote_ticker_enabled?)

      mods =
        AiurApp.child_specs(
          interactive_cli?: false,
          headless?: true,
          dashboard?: false
        )
        |> modules()

      refute ticker_enabled?
      refute Aiur.Events.LsRemoteTicker in mods
    end

    test "the booted test application supervises BranchRefStore without a ticker writing to it" do
      # The flake this guards (#1745): a live ticker replaces the singleton
      # BranchRefStore's refs mid-test, so a synthetic ref recorded by one test
      # vanishes before that test asserts on it.
      assert :ok = Aiur.TestSupport.ensure_branch_ref_store_running()
      assert is_pid(Process.whereis(Aiur.Events.BranchRefStore))
      refute Process.whereis(Aiur.Events.LsRemoteTicker)
    end

    test "production child specs enable the remote ref ticker by default" do
      ticker_enabled? = Application.fetch_env!(:aiur, :ls_remote_ticker_enabled?)
      on_exit(fn -> Application.put_env(:aiur, :ls_remote_ticker_enabled?, ticker_enabled?) end)
      Application.delete_env(:aiur, :ls_remote_ticker_enabled?)

      mods = modules(AiurApp.child_specs(interactive_cli?: false, headless?: true, dashboard?: false))

      assert Aiur.Events.LsRemoteTicker in mods
    end
  end
end
