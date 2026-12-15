defmodule Aiur.MainWatch.PendingVerdictTest do
  use Aiur.TestSupport

  alias Aiur.CI.FailureDigest
  alias Aiur.MainWatch
  alias Aiur.MainWatch.{GitHub, Persistence, State}

  setup do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    :ok
  end

  test "a pending newer CI run keeps an older failure red and dispatches its fixer in one poll" do
    runs = [run(1, "red", "ci", "completed", "failure"), run(2, "new", "python", "completed", "success"), run(3, "new", "ci", "in_progress", nil)]
    assert {:ok, result} = poll(runs)
    results = start_supervised!({Agent, fn -> result end}, id: :poll_results)

    server = launch(result, dispatch: true, poll_fun: fn -> Agent.get(results, & &1) end)
    assert_received {:created, issue}
    assert issue["title"] =~ "red at red"
    assert issue["body"] =~ "sha=red"
    assert %{status: :red, sha: "red", pending_sha: "new"} = state = MainWatch.state(server)
    assert Aiur.MergePolicyCLI.main_state(state, state.completed_at) =~ "main=red sha=red age=0s"
    assert Aiur.MergePolicyCLI.main_state(state, state.completed_at) =~ "pending_sha=new"

    assert {:ok, cancelled} = poll(List.replace_at(runs, 2, run(3, "new", "ci", "completed", "cancelled")))
    Agent.update(results, fn _ -> cancelled end)
    assert %{status: :red, sha: "red", pending_sha: "new"} = reconcile(server)

    assert {:ok, green} = poll(List.replace_at(runs, 2, run(3, "new", "ci", "completed", "success")))
    Agent.update(results, fn _ -> green end)
    assert %{status: :green, sha: "new"} = reconcile(server)
    assert_received {:emitted, "system.main.ci.failed.resolved", %{sha: "new"}}
  end

  test "cancelled or missing newer CI cannot turn an auxiliary success into a green verdict" do
    old_red = run(1, "red", "ci", "completed", "failure")
    auxiliary = run(2, "new", "python", "completed", "success")

    for newer_ci <- [[run(3, "new", "ci", "completed", "cancelled")], []] do
      assert {:ok, result} = poll([old_red, auxiliary] ++ newer_ci)
      assert Enum.map(result.observations, & &1.sha) == ["red"]
      assert hd(result.observations).checks == [%{name: "ci test", conclusion: "failure"}]
    end
  end

  test "the last verdict retains its watched workflow when its run is absent from the next census" do
    previous = observation("red", "failure") |> Map.put(:run_fingerprint, [{"ci", 1, 1, 1, "completed", "failure", 1}])
    auxiliary = run(2, "new", "python", "completed", "success")

    assert {:ok, result} = poll([auxiliary], history: [previous], error_new_checks: true)
    assert result.observations == []

    {state, [_]} = State.observe(State.new(), previous, previous.completed_at)
    initial = %{Persistence.empty() | state: state, commits: ["red"]}
    server = launch(result, initial: initial, dispatch: true)
    assert_received {:created, issue}
    assert issue["body"] =~ "sha=red"
    assert %{status: :red, sha: "red", pending_sha: "new"} = MainWatch.state(server)
  end

  test "a persisted partial green is re-evaluated against the failed CI run on the next poll" do
    older_green = observation("older", "success")
    red = observation("red", "failure") |> Map.put(:run_fingerprint, [{"ci", 1, 1, 1, "completed", "failure", 1}])
    partial_green = observation("new", "success") |> Map.put(:run_fingerprint, [{"python", 2, 1, 2, "completed", "success", 2}])
    {state, []} = State.observe(State.new(), older_green, older_green.completed_at)
    {state, [_]} = State.observe(state, red, red.completed_at)
    {state, [_]} = State.observe(state, partial_green, partial_green.completed_at)
    initial = %{Persistence.empty() | state: state, commits: ["new", "red"]}
    runs = [run(1, "red", "ci", "completed", "failure"), run(2, "new", "python", "completed", "success"), run(3, "new", "ci", "in_progress", nil)]
    assert {:ok, result} = poll(runs, history: state.history)

    server = launch(result, initial: initial, dispatch: true)
    assert_received {:created, issue}
    assert issue["body"] =~ "sha=red"
    assert issue["body"] =~ "Last green: older"
    assert_received {:emitted, "system.main.ci.failed", %{sha: "red"}}
    assert %{status: :red, sha: "red", pending_sha: "new", last_green_sha: "older"} = MainWatch.state(server)
  end

  test "future guard: a newer green CI verdict does not require an older path-filtered workflow" do
    runs = [run(1, "red", "ci", "completed", "failure"), run(4, "red", "docs", "completed", "success"), run(3, "new", "ci", "completed", "success")]
    assert {:ok, result} = poll(runs)
    assert Enum.map(result.observations, & &1.sha) == ["red", "new"]
    assert %{status: :green, sha: "new"} = MainWatch.state(launch(result))
  end

  test "future guard: a failed CI run replaces a prior baseline that included an optional workflow" do
    green = observation("old", "success") |> Map.put(:run_fingerprint, [{"ci", 1, 1, 1, "completed", "success", 1}, {"docs", 4, 1, 4, "completed", "success", 1}])
    {state, []} = State.observe(State.new(), green, green.completed_at)
    initial = %{Persistence.empty() | state: state, commits: ["old"]}
    runs = [run(1, "red", "ci", "completed", "failure"), run(3, "new", "ci", "completed", "success")]
    assert {:ok, result} = poll(runs, history: state.history, test_commits: ["new", "red", "old"])
    assert Enum.map(result.observations, & &1.sha) == ["red", "new"]
    assert %{status: :green, sha: "new"} = MainWatch.state(launch(result, initial: initial))
  end

  test "a passing CI job on a still-pending SHA cannot clear an older red verdict" do
    runs = [run(1, "red", "ci", "completed", "failure"), run(5, "mid", "ci", "completed", "success"), run(6, "mid", "docs", "in_progress", nil), run(2, "new", "python", "completed", "success")]
    assert {:ok, result} = poll(runs, test_commits: ["new", "mid", "red"])
    assert Enum.map(result.observations, & &1.sha) == ["red"]
    assert %{status: :red, sha: "red", pending_sha: "new"} = MainWatch.state(launch(result))
  end

  test "a persisted false green restores and dispatches retained red even after twenty newer pushes" do
    red = observation("red", "failure") |> Map.put(:run_fingerprint, [{"ci", 1, 1, 1, "completed", "failure", 1}])
    partial_green = observation("old-partial", "success") |> Map.put(:run_fingerprint, [{"python", 2, 1, 2, "completed", "success", 2}])
    {state, [_]} = State.observe(State.new(), red, red.completed_at)
    {state, [_]} = State.observe(state, partial_green, partial_green.completed_at)
    commits = ["new" | Enum.map(1..19, &"newer-#{&1}")]
    initial = %{Persistence.empty() | state: state, commits: ["old-partial", "red"]}
    assert {:ok, result} = poll([run(2, "new", "python", "completed", "success")], history: state.history, test_commits: commits)
    assert result.observations == []

    server = launch(result, initial: initial, dispatch: true)
    assert %{status: :red, sha: "red", pending_sha: "new"} = MainWatch.state(server)
    assert_received {:created, issue}
    assert issue["body"] =~ "sha=red"
    assert_received {:emitted, "system.main.ci.failed", %{sha: "red"}}
  end

  test "future guard: repairing a false green does not emit an old failure when a newer green is already complete" do
    red = observation("red", "failure") |> Map.put(:run_fingerprint, [{"ci", 1, 1, 1, "completed", "failure", 1}])
    partial = observation("partial", "success") |> Map.put(:run_fingerprint, [{"python", 2, 1, 2, "completed", "success", 2}])
    state = State.record_history(State.new(), red, red.completed_at)
    {state, []} = State.observe(state, partial, partial.completed_at)
    initial = %{Persistence.empty() | state: state, commits: ["partial", "red"]}

    result = %{
      observations: [observation("fixed", "success")],
      commits: ["fixed", "partial", "red"],
      runs: [],
      watched_workflows: [],
      required_workflows: %{"partial" => ["ci", "python"], "red" => ["ci"]},
      actions_write: false
    }

    assert %{status: :green, sha: "fixed"} = MainWatch.state(launch(result, initial: initial))
    refute_received {:emitted, "system.main.ci.failed", _}
    refute_received {:emitted, "system.main.ci.failed.resolved", _}
  end

  test "a retained failed run is not hidden by an unrelated success on the same SHA" do
    red = observation("red", "failure") |> Map.put(:run_fingerprint, [{"ci", 1, 1, 1, "completed", "failure", 1}])
    {state, [_]} = State.observe(State.new(), red, red.completed_at)
    initial = %{Persistence.empty() | state: state, commits: ["red"]}
    assert {:ok, result} = poll([run(2, "red", "python", "completed", "success")], history: state.history)
    assert result.observations == []
    assert %{status: :red, sha: "red", pending_sha: "new"} = MainWatch.state(launch(result, initial: initial))
  end

  test "a successful workflow with a failing check remains red until that workflow passes" do
    runs = [run(1, "red", "ci", "completed", "success"), run(2, "new", "python", "completed", "success")]
    assert {:ok, result} = poll(runs)
    assert Enum.map(result.observations, & &1.sha) == ["red"]
    assert %{status: :red, sha: "red", pending_sha: "new"} = MainWatch.state(launch(result))
  end

  test "a retained run failure and a sibling check failure both need recovery" do
    red =
      observation("red", "failure")
      |> Map.merge(%{run_fingerprint: [{"ci", 1, 1, 1, "completed", "failure", 1}, {"docs", 4, 1, 4, "completed", "success", 1}], failed_workflows: ["ci", "docs"]})

    {state, [_]} = State.observe(State.new(), red, red.completed_at)
    initial = %{Persistence.empty() | state: state, commits: ["red"]}
    assert {:ok, result} = poll([run(3, "new", "ci", "completed", "success")], history: state.history)
    assert result.observations == []
    assert %{status: :red, sha: "red", pending_sha: "new"} = MainWatch.state(launch(result, initial: initial))
  end

  test "a failed check alerts even while another workflow on that SHA is pending" do
    runs = [run(1, "red", "ci", "completed", "success"), run(4, "red", "docs", "in_progress", nil), run(2, "new", "python", "completed", "success")]
    assert {:ok, result} = poll(runs)
    assert Enum.map(result.observations, & &1.sha) == ["red"]
    server = launch(result, dispatch: true)
    assert_received {:created, %{"body" => body}}
    assert body =~ "sha=red"
    assert %{status: :red, sha: "red", pending_sha: "new"} = MainWatch.state(server)
  end

  test "future guard: a failed check does not make a passing path-filtered sibling mandatory for recovery" do
    runs = [run(1, "red", "ci", "completed", "success"), run(4, "red", "docs", "completed", "success"), run(3, "new", "ci", "completed", "success")]
    assert {:ok, result} = poll(runs)
    assert Enum.map(result.observations, & &1.sha) == ["red", "new"]
    assert %{status: :green, sha: "new"} = MainWatch.state(launch(result))
  end

  test "a completed failed workflow without visible checks remains red with unknown details" do
    runs = [run(1, "red", "ci", "completed", "failure"), run(2, "new", "python", "completed", "success"), run(3, "new", "ci", "in_progress", nil)]
    assert {:ok, %{observations: [red]} = result} = poll(runs, no_red_checks: true)
    assert red.checks == []
    assert red.digest.tests == :unknown
    server = launch(result, dispatch: true)
    assert_received {:created, %{"body" => body}}
    assert body =~ "Unknown; inspect the failing checks."
    assert %{status: :red, sha: "red"} = MainWatch.state(server)
  end

  test "a completed failed workflow stays red while its check details are still in progress" do
    runs = [run(1, "red", "ci", "completed", "failure"), run(2, "new", "python", "completed", "success"), run(3, "new", "ci", "in_progress", nil)]
    assert {:ok, %{observations: [red]} = result} = poll(runs, red_check_pending: true)
    assert red.checks == []
    assert red.digest.tests == :unknown
    server = launch(result, dispatch: true)
    assert_received {:created, %{"body" => body}}
    assert body =~ "sha=red"
    assert %{status: :red, sha: "red"} = MainWatch.state(server)
  end

  test "newly available check details replace a provisional failure on the next poll" do
    runs = [run(1, "red", "ci", "completed", "failure")]
    assert {:ok, %{observations: [partial]}} = poll(runs, error_annotations: true)
    assert partial.digest.tests == :unknown
    assert {:ok, %{observations: [retried]}} = poll(runs, history: [partial])
    assert retried.digest.tests == []
    assert {:ok, %{observations: [provisional]}} = poll(runs, no_red_checks: true)
    assert provisional.digest.tests == :unknown
    assert {:ok, %{observations: [detailed]}} = poll(runs, history: [provisional])
    assert detailed.checks == [%{name: "ci test", conclusion: "failure"}]
    assert detailed.digest.tests == []
  end

  test "passing checks do not make missing failure details cacheable" do
    runs = [run(1, "red", "ci", "completed", "failure")]
    assert {:ok, %{observations: [provisional]}} = poll(runs, red_passing_checks: true)
    assert provisional.checks == [%{name: "setup", conclusion: "success"}]
    assert {:ok, %{observations: [detailed]}} = poll(runs, history: [provisional])
    assert detailed.checks == [%{name: "ci test", conclusion: "failure"}]
  end

  test "a pending newer SHA cannot hide an older red behind a failing check lookup" do
    runs = [run(1, "red", "ci", "completed", "failure"), run(2, "new", "python", "completed", "success"), run(3, "new", "ci", "in_progress", nil)]
    assert {:ok, result} = poll(runs, error_new_checks: true)
    server = launch(result, dispatch: true)
    assert_received {:created, %{"body" => body}}
    assert body =~ "sha=red"
    assert %{status: :red, sha: "red", pending_sha: "new"} = MainWatch.state(server)
  end

  test "a newer completed workflow whose checks have not appeared cannot hide an older red" do
    runs = [run(1, "red", "ci", "completed", "failure"), run(3, "new", "ci", "completed", "success")]
    assert {:ok, result} = poll(runs, no_new_checks: true)
    server = launch(result, dispatch: true)
    assert_received {:created, %{"body" => body}}
    assert body =~ "sha=red"
    assert %{status: :red, sha: "red", pending_sha: "new"} = MainWatch.state(server)
  end

  test "a newer failure survives older lookup errors and retains the nearest earlier green" do
    runs = [run(1, "red", "ci", "completed", "failure"), run(5, "mid", "ci", "completed", "success"), run(6, "mid", "docs", "in_progress", nil)]
    assert {:ok, result} = poll(runs, test_commits: ["red", "mid"], error_mid_checks: true)
    server = launch(result, dispatch: true)
    assert_received {:created, %{"body" => body}}
    assert body =~ "sha=red"
    assert %{status: :red, sha: "red"} = MainWatch.state(server)
    runs = [run(1, "red", "ci", "completed", "failure"), run(7, "old", "ci", "completed", "success")]
    assert {:ok, result} = poll(runs, test_commits: ["red", "old"])
    assert Enum.map(result.observations, & &1.sha) == ["old", "red"]
    stop_supervised!(MainWatch)
    assert %{status: :red, last_green_sha: "old"} = MainWatch.state(launch(result))
  end

  test "diagnostic and suspect lookups preserve enough request budget to file a fixer" do
    parent = self()
    red = observation("red", "failure")
    result = %{observations: [red], commits: ["red"], runs: [], actions_write: false}

    overrides = [
      request_fun: fn _ -> {:ok, :allowed} end,
      poll_fun: fn _, _, opts ->
        for _ <- 1..48, do: assert({:ok, :allowed} = opts[:request_fun].(%{caller: "commit_ci_check_runs"}))
        send(parent, {:diagnostic_outcomes, for(_ <- 1..20, do: opts[:request_fun].(%{caller: "ci_failure_digest"}))})
        send(parent, {:backfill_outcome, opts[:request_fun].(%{caller: "commit_ci_check_runs", main_watch_optional: true})})
        {:ok, result}
      end,
      suspects_fun: fn _, _, _, _, opts ->
        outcomes = for _ <- 1..20, do: opts[:request_fun].(%{caller: "main_watch_suspects"})
        send(parent, {:suspect_outcomes, outcomes})
        %{pull_requests: [], complete: false}
      end,
      fixer_open: fn _, opts ->
        with {:ok, :allowed} <- opts[:request_fun].(%{caller: "main_fixer_open_issues"}), do: {:ok, []}
      end,
      fixer_create: fn issue, opts ->
        with {:ok, :allowed} <- opts[:request_fun].(%{caller: "main_fixer_create"}) do
          send(parent, {:created, issue})
          {:ok, %{"number" => 7}}
        end
      end
    ]

    assert %{status: :red, sha: "red"} = MainWatch.state(launch(result, dispatch: true, overrides: overrides))
    assert_received {:diagnostic_outcomes, diagnostic_outcomes}
    assert Enum.all?(diagnostic_outcomes, &(&1 == {:error, :main_watch_request_limit}))
    assert_received {:backfill_outcome, {:error, :main_watch_request_limit}}
    assert_received {:suspect_outcomes, outcomes}
    assert Enum.all?(outcomes, &(&1 == {:error, :main_watch_request_limit}))
    assert_received {:created, %{"body" => body}}
    assert body =~ "sha=red"
  end

  test "future guard: a newer failing workflow does not invalidate an older complete green outside the window" do
    green = observation("old-green", "success") |> Map.put(:run_fingerprint, [{"python", 2, 1, 2, "completed", "success", 2}])
    {state, []} = State.observe(State.new(), green, green.completed_at)
    initial = %{Persistence.empty() | state: state, commits: ["old-green"]}
    commits = ["new", "red" | Enum.map(1..18, &"newer-#{&1}")]
    assert {:ok, result} = poll([run(1, "red", "ci", "completed", "failure")], history: state.history, test_commits: commits)

    server = launch(result, initial: initial, dispatch: true)
    assert_received {:created, issue}
    assert issue["body"] =~ "Last green: old-green"
    assert %{status: :red, sha: "red", last_green_sha: "old-green"} = MainWatch.state(server)
  end

  test "future guard: a complete cached green remains the last verdict for a pending head" do
    green = observation("green", "success") |> Map.put(:run_fingerprint, [{"ci", 1, 1, 1, "completed", "success", 1}])
    {state, []} = State.observe(State.new(), green, green.completed_at)
    initial = %{Persistence.empty() | state: state, commits: ["green", "red"]}

    runs = [
      %{sha: "new", name: "python", status: "completed", conclusion: "success", completed_at: green.completed_at},
      %{sha: "new", name: "ci", status: "in_progress", conclusion: nil, completed_at: nil}
    ]

    result = %{observations: [observation("red", "failure")], commits: ["new", "green", "red"], runs: runs, watched_workflows: [], actions_write: false}

    assert %{status: :pending, pending_sha: "new", last_status: :green, sha: "green"} = MainWatch.state(launch(result, initial: initial))
  end

  test "a head without a verdict shows pending and preserves the last green SHA and age" do
    green = observation("old", "success")
    result = %{observations: [green], commits: ["new", "old"], runs: [], actions_write: false}
    server = launch(result)

    assert %{status: :pending, pending_sha: "new", last_status: :green, sha: "old"} = state = MainWatch.state(server)
    assert Aiur.MergePolicyCLI.main_state(state, green.completed_at + 3_000) == "main=pending sha=new last_known=green last_sha=old age=3s"
  end

  test "an auxiliary success does not replace a prior green when its CI run has not appeared" do
    green = observation("old", "success") |> Map.put(:run_fingerprint, [{"ci", 1, 1, 1, "completed", "success", 1}])
    {state, []} = State.observe(State.new(), green, green.completed_at)
    initial = %{Persistence.empty() | state: state, commits: ["old"]}
    assert {:ok, result} = poll([run(2, "new", "python", "completed", "success")], history: state.history, test_commits: ["new", "old"])
    assert result.observations == []
    assert %{status: :pending, pending_sha: "new", last_status: :green, sha: "old"} = MainWatch.state(launch(result, initial: initial))
  end

  test "a known auxiliary workflow cannot replace a missing CI verdict" do
    green = observation("old", "success") |> Map.put(:run_fingerprint, [{"ci", 1, 1, 1, "completed", "success", 1}, {"python", 2, 1, 2, "completed", "success", 2}])
    {state, []} = State.observe(State.new(), green, green.completed_at)
    initial = %{Persistence.empty() | state: state, commits: ["old"]}
    assert {:ok, result} = poll([run(2, "new", "python", "completed", "success")], history: state.history, test_commits: ["new", "old"])
    assert result.observations == []
    assert %{status: :pending, pending_sha: "new", last_status: :green, sha: "old"} = MainWatch.state(launch(result, initial: initial))
  end

  test "a head with no previous verdict shows pending with an unknown last verdict" do
    result = %{observations: [], commits: ["new"], runs: [], actions_write: false}
    server = launch(result)

    assert %{status: :pending, pending_sha: "new", last_status: :unknown, sha: nil} = state = MainWatch.state(server)
    assert Aiur.MergePolicyCLI.main_state(state, 0) == "main=pending sha=new last_known=unknown last_sha=unknown age=unknown"
  end

  test "an older green observation cannot clear a retained newer red verdict" do
    red = observation("red", "failure")
    {state, [_]} = State.observe(State.new(), red, red.completed_at)
    initial = %{Persistence.empty() | state: state, commits: ["red", "old"]}
    result = %{observations: [observation("old", "success")], commits: ["new", "red", "old"], runs: [], actions_write: false}
    server = launch(result, initial: initial)

    assert %{status: :red, sha: "red", pending_sha: "new"} = MainWatch.state(server)
  end

  defp poll(runs, opts \\ []) do
    new_checks = [check(2, "python", "success")] ++ if(Enum.any?(runs, &(&1["id"] == 3 and &1["conclusion"] == "success")), do: [check(3, "ci test", "success")], else: [])
    new_checks = if opts[:no_new_checks], do: [], else: new_checks

    request = fn %{url: url} -> response(url, runs, new_checks, opts) end
    GitHub.poll("main", [], [token: "test-gh-token", request_fun: request, actions_write: false] ++ opts)
  end

  defp response(url, runs, checks, opts) do
    cond do
      String.contains?(url, "/commits?") -> ok(Enum.map(Keyword.get(opts, :test_commits, ["new", "red"]), &%{"sha" => &1}))
      String.contains?(url, "event=push") -> ok(%{"workflow_runs" => runs})
      String.contains?(url, "/actions/runs?") -> ok(%{"workflow_runs" => []})
      String.contains?(url, "/commits/red/check-runs?") -> ok(%{"check_runs" => red_checks(opts)})
      String.contains?(url, "/commits/old/check-runs?") -> ok(%{"check_runs" => [check(7, "ci test", "success")]})
      String.contains?(url, "/commits/mid/check-runs?") -> if(opts[:error_mid_checks], do: {:error, :offline}, else: ok(%{"check_runs" => [check(5, "ci test", "success")]}))
      true -> extra_response(url, checks, opts)
    end
  end

  defp extra_response(url, checks, opts) do
    cond do
      String.contains?(url, "/commits/new/check-runs?") -> if(opts[:error_new_checks], do: {:error, :offline}, else: ok(%{"check_runs" => checks}))
      String.ends_with?(url, "/status") -> ok(%{"statuses" => []})
      String.contains?(url, "/annotations?") -> if(opts[:error_annotations], do: {:error, :offline}, else: ok([]))
      String.contains?(url, "/contents/") -> ok(%{"encoding" => "base64", "content" => ""})
      String.contains?(url, "/issues?") -> ok([])
      true -> flunk("unexpected request #{url}")
    end
  end

  defp launch(result, opts \\ []) do
    parent = self()
    watch = %{on_red: if(opts[:dispatch], do: "dispatch_fixer", else: "alert"), fixer_label: "main-fix", workflows: [], canary_minutes: 0}

    options = [
      name: nil,
      subscribe: false,
      config: watch,
      repo: "owner/repo",
      branch: "main",
      actions_write: false,
      interval_ms: 60_000,
      load_fun: fn _, _ -> Keyword.get(opts, :initial, Persistence.empty()) end,
      poll_fun: fn _, _, _ -> {:ok, Keyword.get(opts, :poll_fun, fn -> result end).()} end,
      suspects_fun: fn _, _, _, _, _ -> [] end,
      save_fun: fn _, _, data ->
        send(parent, {:saved, data})
        :ok
      end,
      emit_fun: fn topic, payload ->
        send(parent, {:emitted, topic, payload})
        :ok
      end,
      fixer_open: fn _, _ -> {:ok, []} end,
      fixer_create: fn issue, _ ->
        send(parent, {:created, issue})
        {:ok, %{"number" => 7}}
      end,
      fixer_refresh: fn -> :ok end,
      fixer_read: fn _ -> :miss end,
      fixer_write: fn _ -> :ok end,
      fixer_snapshot: fn -> %{running: []} end
    ]

    server = start_supervised!({MainWatch, Keyword.merge(options, Keyword.get(opts, :overrides, []))})
    receive_barrier({:saved, _})
    MainWatch.state(server)
    flush_saved()
    server
  end

  defp reconcile(server) do
    send(server, :poll)
    receive_barrier({:saved, _})
    state = MainWatch.state(server)
    flush_saved()
    state
  end

  defp flush_saved do
    receive do
      {:saved, _} -> flush_saved()
    after
      0 -> :ok
    end
  end

  defp observation(sha, conclusion) do
    at = System.system_time(:millisecond)
    %{sha: sha, completed_at: at, checks: [%{name: "ci test", conclusion: conclusion}], digest: %FailureDigest{signature: "failure", tests: :unknown}, run_urls: ["run"]}
  end

  defp run(id, sha, name, status, conclusion) do
    now = DateTime.utc_now() |> DateTime.to_iso8601()

    %{
      "id" => id,
      "head_sha" => sha,
      "head_branch" => "main",
      "event" => "push",
      "name" => name,
      "status" => status,
      "conclusion" => conclusion,
      "check_suite_id" => id,
      "run_attempt" => 1,
      "created_at" => now,
      "updated_at" => now,
      "html_url" => "https://example.test/#{id}"
    }
  end

  defp check(suite, name, conclusion),
    do: %{"id" => suite, "name" => name, "check_suite" => %{"id" => suite}, "app" => %{"slug" => "github-actions"}, "status" => "completed", "conclusion" => conclusion}

  defp red_checks(opts) do
    cond do
      opts[:no_red_checks] -> []
      opts[:red_check_pending] -> [Map.merge(check(1, "ci test", "failure"), %{"status" => "in_progress", "conclusion" => nil})]
      opts[:red_passing_checks] -> [check(1, "setup", "success")]
      true -> [check(1, "ci test", "failure")]
    end
  end

  defp ok(body), do: {:ok, %{status: 200, body: body, headers: []}}
end
