defmodule Aiur.CiDispatchBoot do
  @moduledoc false
  require Logger
  alias Aiur.CiDispatchBoot.{AccessSettings, GitHubClient}
  alias Aiur.BuildQueue.{Model, Server, Store}

  @spec run(binary(), binary(), binary()) :: no_return()
  def run(config_path, _identity_mode, report_path) do
    configure(config_path, report_path)
    seed_build_queue()
    attach_cycle_observer()

    case Application.ensure_all_started(:aiur) do
      {:ok, _apps} ->
        orchestrator = monitor_supervised(Aiur.Orchestrator)
        build_queue = monitor_supervised(Server)
        await_polls(orchestrator, build_queue, 0, MapSet.new(), System.monotonic_time(:millisecond) + 180_000)
        System.halt(0)

      {:error, reason} ->
        raise "Aiur release failed to start: #{inspect(reason)}"
    end
  end

  # #8264: no tracker label read ever answers; boot must still bind the dashboard endpoint.
  @spec run_blocked_label_read(binary(), binary()) :: no_return()
  def run_blocked_label_read(config_path, report_path) do
    configure(config_path, report_path)
    Application.put_env(:aiur, :no_dashboard, false)
    Application.put_env(:aiur, :ci_dispatch_fixture_block_label_reads, true)
    seed_build_queue()
    {:ok, _apps} = Application.ensure_all_started(:aiur)
    port = await_bound_port(System.monotonic_time(:millisecond) + 60_000)
    status = GenServer.call(Aiur.Project.name(Server), :status, 2_000)
    if status != :initializing, do: raise("BuildQueue.Server should still wait on the held label read, got #{inspect(status)}")
    unless File.read!(report_path) =~ "label_read_hold", do: raise("the fixture's first label read was never made")
    Logger.info("CI fixture endpoint bound with a held label read port=#{port}")
    Logger.flush()
    System.halt(0)
  end

  defp await_bound_port(deadline) do
    case Aiur.HttpServer.bound_port() do
      port when is_integer(port) and port > 0 ->
        port

      _ ->
        if System.monotonic_time(:millisecond) > deadline, do: raise("dashboard endpoint never bound while the label read was held")
        Process.sleep(200)
        await_bound_port(deadline)
    end
  end

  defp configure(config_path, report_path) do
    Application.put_env(:aiur, :ci_dispatch_fixture_owner, self())
    Application.put_env(:aiur, :workflow_file_path, config_path)
    state_root = System.get_env("AIUR_CI_DISPATCH_STATE_DIR", "/tmp/aiur-ci-dispatch")
    Application.put_env(:aiur, :log_file, Path.join(state_root, "daemon.log"))
    Application.put_env(:aiur, :runtime_state_dir, Path.join(state_root, "runtime"))
    Application.put_env(:aiur, :decision_state_dir, Path.join(state_root, "decisions"))
    Application.put_env(:aiur, :machine_state_dir, Path.join(state_root, "machine"))
    Application.put_env(:aiur, :executor_state_dir, Path.join(state_root, "executor"))

    Application.put_env(:aiur, :tracker_adapters, %{
      "github" => Aiur.CiDispatchFixture,
      "linear" => Aiur.Linear.Tracker,
      "memory" => Aiur.Memory.Tracker
    })

    Application.put_env(:aiur, :executor_recording?, true)
    Application.put_env(:aiur, :projects_enabled?, false)
    Application.put_env(:aiur, :orchestrator_initial_poll?, true)
    Application.put_env(:aiur, :headless, true)
    Application.put_env(:aiur, :no_dashboard, true)
    Application.put_env(:aiur, :github_access_settings_provider, AccessSettings)
    Application.put_env(:aiur, :repository_services?, false)
    Application.put_env(:aiur, :resolve_github_token_on_boot, false)
    Application.put_env(:aiur, :github_client_module, GitHubClient)
    Application.put_env(:aiur, :open_ticket_poll?, false)
    Application.put_env(:aiur, :github_quota_refresh?, false)
    Application.put_env(:aiur, :label_catalogue_refresh?, false)
    Application.put_env(:aiur, :model_discovery_refresh?, false)
    Application.put_env(:aiur, :ls_remote_ticker_enabled?, false)
    Application.put_env(:req, :default_options, adapter: Aiur.TestHTTPGuard)
    Application.put_env(:aiur, :ci_dispatch_fixture_report, report_path)
  end

  defp attach_cycle_observer do
    owner = self()
    {:ok, _started} = Application.ensure_all_started(:telemetry)
    :ok = :telemetry.attach("ci-dispatch-cycle", [:aiur, :orchestrator, :dispatch_cycle, :stop], &__MODULE__.dispatch_cycle_completed/4, owner)
    :ok = :telemetry.attach("ci-build-queue-reconcile", [:aiur, :build_queue, :reconcile], &__MODULE__.build_queue_reconciled/4, owner)
  end

  @spec dispatch_cycle_completed(list(), map(), map(), pid()) :: :ok
  def dispatch_cycle_completed(_event, measurements, _metadata, owner), do: send(owner, {:dispatch_cycle_completed, measurements.poll_cycles_completed})

  @spec build_queue_reconciled(list(), map(), map(), pid()) :: :ok
  def build_queue_reconciled(_event, _measurements, metadata, owner), do: send(owner, {:build_queue_reconciled, Map.get(metadata, :reconcile)})

  defp monitor_supervised(module) do
    name = Aiur.Project.name(module)
    server_pid = GenServer.whereis(name)
    if not is_pid(server_pid), do: raise("#{inspect(module)} was not supervised")
    {server_pid, Process.monitor(server_pid)}
  end

  defp await_polls(orchestrator, build_queue, polls, records, deadline) do
    remaining = max(deadline - System.monotonic_time(:millisecond), 0)

    receive do
      {:DOWN, ref, :process, pid, reason} ->
        cond do
          {pid, ref} == orchestrator -> raise "Aiur.Orchestrator terminated during fixture run: #{inspect(reason)}"
          {pid, ref} == build_queue -> raise "Aiur.BuildQueue.Server terminated during fixture run: #{inspect(reason)}"
          true -> await_polls(orchestrator, build_queue, polls, records, deadline)
        end

      {:ci_dispatch_fixture_recorded, record} ->
        records = MapSet.put(records, record)
        if polls >= 3, do: finish_when_ready(orchestrator, build_queue, polls, records, deadline), else: await_polls(orchestrator, build_queue, polls, records, deadline)

      {:build_queue_reconciled, _reconcile} ->
        assert_supervisor_pid(Server, elem(build_queue, 0))
        await_polls(orchestrator, build_queue, polls, records, deadline)

      {:dispatch_cycle_completed, completed} ->
        assert_supervisor_pid(Aiur.Orchestrator, elem(orchestrator, 0))

        if completed >= 3 do
          finish_when_ready(orchestrator, build_queue, completed, records, deadline)
        else
          await_polls(orchestrator, build_queue, max(polls, completed), records, deadline)
        end
    after
      remaining -> raise "dispatch fixture timed out after #{polls} completed polls"
    end
  end

  defp finish_when_ready(orchestrator, build_queue, polls, records, deadline) do
    state = :sys.get_state(elem(orchestrator, 0))
    polled_issues = Map.new(Map.values(state.last_polled_issues), &{&1.identifier, &1})
    assert_authorized_issue(polled_issues["fixture#105"])

    required_records = MapSet.new(["core_read_hold", "blocker_hydration_hold", "build_queue_blocker_hold", "state_write:102:in-progress", "state_write:105:in-progress"])

    if MapSet.subset?(required_records, records) do
      assert_build_queue_server(elem(build_queue, 0))
      assert_fixture_state(state, System.get_env("AIUR_CI_DISPATCH_REPORT"))
      Logger.info("CI fixture completed dispatch poll count=#{polls}")
      Logger.flush()
    else
      await_polls(orchestrator, build_queue, polls, records, deadline)
    end
  end

  defp assert_supervisor_pid(module, expected_pid) do
    unless Process.alive?(expected_pid), do: raise("#{inspect(module)} terminated during fixture run")
  end

  defp assert_build_queue_server(expected_pid) do
    assert_supervisor_pid(Server, expected_pid)
    state = :sys.get_state(expected_pid)

    if state.native_blockers["108"] == {:unknown, :github_budget_hold} do
      response = GenServer.call(expected_pid, :read_model)
      unless is_map(response) and response[:page] == "build-queue", do: raise("BuildQueue.Server did not answer with its read model: #{inspect(response)}")
    else
      raise "BuildQueue.Server did not hydrate and classify the fixture blocker: blockers=#{inspect(state.native_blockers)} document=#{inspect(state.document)} phase=#{inspect(state.phase)} status=#{inspect(state.status)}"
    end
  end

  defp seed_build_queue do
    now = DateTime.utc_now()

    queue = fn id, name, kind, root, feature ->
      %Model.Queue{id: id, name: name, kind: kind, root: root, feature: feature, held: false, generation: 0, created_at: now}
    end

    item = %Model.Item{issue_id: "108", queue_id: "q-c001", position: nil, hold: nil, override: nil, promoted_at: nil, added_at: now}

    document = %{
      queues: [queue.("q-b001", "CI build order", :build_order, 900, nil), queue.("q-c001", "CI fixture", :feature, nil, "ci-fixture")],
      items: [item],
      edges: [],
      intents: [],
      latches: []
    }

    :ok = Store.save(document)
  end

  defp assert_fixture_state(state, report_path) do
    issues = Map.new(Map.values(state.last_polled_issues), &{&1.identifier, &1})
    assert_required_issues(issues, state, report_path)
    assert_authorized_issue(issues["fixture#105"])
    assert_blocker_shapes(issues)
    assert_dispatch_outcomes(state, report_path)
  end

  defp assert_required_issues(issues, state, report_path) do
    required = ~w(fixture#101 fixture#102 fixture#103 fixture#104 fixture#105 fixture#106 fixture#107)
    missing = Enum.reject(required, &Map.has_key?(issues, &1))
    if missing != [], do: raise("fixture poll omitted expected tickets: #{inspect(missing)}; observed=#{inspect(Map.keys(state.last_polled_issues))} report=#{File.read!(report_path)}")
    unless issues["fixture#104"].labels == ["build-lane:ci-fixture", "other:todo"], do: raise("foreign-instance todo fixture must carry only the other instance's active label")
  end

  defp assert_authorized_issue(issue) do
    unless issue.dispatch_authorized? and issue.dispatch_authorization_source == "label_applier",
      do: raise("single-account tracker authorization did not accept the operator label applier")
  end

  defp assert_blocker_shapes(issues) do
    unless Enum.any?(issues["fixture#101"].blocked_by, &(&1.state == "in-progress")), do: raise("open blocker fixture was lost")
    unless Enum.any?(issues["fixture#102"].blocked_by, &(&1.state == "done")), do: raise("closed blocker fixture was lost")
    unless Enum.any?(issues["fixture#103"].blocked_by, &(Map.get(&1, :state) == nil)), do: raise("cache-miss blocker fixture was lost")
  end

  defp assert_dispatch_outcomes(state, report_path) do
    unless get_in(state.feature_supply, [:sample, :declines, "foreign_owner"]) == 1,
      do: raise("daemon feature-supply observer did not record the foreign-owner decline: #{inspect(state.feature_supply)}")

    required_declines = ["101", "103", "106", "107"]
    missing_declines = Enum.reject(required_declines, &Map.has_key?(state.dispatch_declines, &1))
    if missing_declines != [], do: raise("dispatcher did not evaluate expected tickets: #{inspect(missing_declines)}; declines=#{inspect(state.dispatch_declines)} report=#{File.read!(report_path)}")
    selected = state.dispatch_selections |> Enum.map(& &1.chosen) |> MapSet.new()
    unless MapSet.subset?(MapSet.new(["fixture#102", "fixture#105"]), selected), do: raise("closed-blocker and runnable fixtures were not selected: #{inspect(selected)}")
    if state.poll_cycles_completed < 3, do: raise("fewer than three dispatch polls completed")
  end
end

defmodule Aiur.CiDispatchBoot.GitHubClient do
  @moduledoc false

  @spec ensure_preflight() :: :ok
  def ensure_preflight, do: :ok
end

defmodule Aiur.CiDispatchBoot.AccessSettings do
  @moduledoc false
  @behaviour Aiur.GitHub.Access.SettingsProvider
  alias Aiur.GitHub.Access.Settings

  @impl true
  @spec settings() :: Aiur.GitHub.Access.Settings.t()
  def settings do
    github = Aiur.Config.settings!().tracker.github
    app_account = if github.github_app, do: github.github_app.account
    base = Settings.new(System.get_env("AIUR_CI_DISPATCH_STATE_DIR", "/tmp/aiur-ci-dispatch"), repo: "aiur-team/aiur", app_account: app_account, bot_account: github.bot_account)
    %{base | budget_enabled?: false}
  end
end
