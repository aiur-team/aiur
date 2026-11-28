defmodule Aiur.CiDispatchBoot do
  @moduledoc false
  require Logger
  alias Aiur.BuildQueue.ReadModel
  alias Aiur.CiDispatchBoot.{AccessSettings, GitHubClient}
  alias Aiur.Orchestrator.FeatureSupplySnapshot
  alias Aiur.Project

  @spec run(binary(), binary(), binary()) :: no_return()
  def run(config_path, identity_mode, report_path) do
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

    Application.put_env(:aiur, :executor_recording?, false)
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
    Application.put_env(:aiur, :ci_dispatch_fixture_identity, identity_mode)

    case Application.ensure_all_started(:aiur) do
      {:ok, _apps} ->
        assert_build_queue_budget_hold()
        await_polls(0, System.monotonic_time(:millisecond) + 180_000)
        System.halt(0)

      {:error, reason} ->
        raise "Aiur release failed to start: #{inspect(reason)}"
    end
  end

  defp await_polls(previous, deadline) do
    cond do
      System.monotonic_time(:millisecond) > deadline -> raise("dispatch fixture timed out")
      is_nil(GenServer.whereis(Project.name(Aiur.Orchestrator))) -> raise("Aiur.Orchestrator terminated during fixture run")
      true -> poll_state(previous, deadline, GenServer.whereis(Project.name(Aiur.Orchestrator)))
    end
  end

  defp poll_state(previous, deadline, pid) do
    state = :sys.get_state(pid)
    polls = state.poll_cycles_completed

    if polls >= 3 do
      assert_fixture_state(state, System.get_env("AIUR_CI_DISPATCH_REPORT"))
      Logger.info("CI fixture completed dispatch poll count=#{polls}")
      Logger.flush()
    else
      Process.sleep(100)
      if not state.poll_check_in_progress, do: send(pid, :run_poll_cycle)
      await_polls(max(polls, previous), deadline)
    end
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
    if "other:todo" not in issues["fixture#104"].labels, do: raise("foreign-instance state label fixture was lost")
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
    feature_supply = FeatureSupplySnapshot.build(state, Map.values(state.last_polled_issues))
    unless feature_supply.declines["foreign_owner"] == 1, do: raise("foreign-owner feature decline was not recorded: #{inspect(feature_supply.declines)}")

    required_declines = ["101", "103", "106", "107"]
    missing_declines = Enum.reject(required_declines, &Map.has_key?(state.dispatch_declines, &1))
    if missing_declines != [], do: raise("dispatcher did not evaluate expected tickets: #{inspect(missing_declines)}; declines=#{inspect(state.dispatch_declines)} report=#{File.read!(report_path)}")
    selected = state.dispatch_selections |> Enum.map(& &1.chosen) |> MapSet.new()
    unless "fixture#102" in selected, do: raise("closed-blocker fixture was not selected: #{inspect(selected)}")
    unless String.contains?(File.read!(report_path), "state_write:105:in-progress"), do: raise("runnable fixture was not dispatched: #{inspect(selected)}")
    if state.poll_cycles_completed < 3, do: raise("fewer than three dispatch polls completed")
  end

  defp assert_build_queue_budget_hold do
    document = %{items: [%{queue_id: "feature", issue_id: "108"}], queues: [%{id: "feature", kind: :feature}]}
    terminal_states = MapSet.new(["done", "closed", "cancelled", "canceled"])

    case ReadModel.cached_native_blockers(document, %{}, Aiur.CiDispatchFixture, terminal_states) do
      %{"108" => {:unknown, :github_budget_hold}} -> :ok
      other -> raise "build queue did not classify the fixture budget hold: #{inspect(other)}"
    end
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
    base = Settings.new(System.get_env("AIUR_CI_DISPATCH_STATE_DIR", "/tmp/aiur-ci-dispatch"), repo: "aiur-team/aiur")
    %{base | budget_enabled?: false}
  end
end
