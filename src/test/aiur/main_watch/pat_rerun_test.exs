defmodule Aiur.MainWatch.PatRerunTest do
  use Aiur.TestSupport
  alias Aiur.{AlertFeed, AlertLedger}
  alias Aiur.CI.FailureDigest
  alias Aiur.MainWatch
  alias Aiur.MainWatch.Persistence
  alias Aiur.TestSupport.Isolation

  @permission_alert "system.github.actions_write_unavailable"
  @permission_response %{status: 403, body: %{"message" => "Resource not accessible by personal access token"}}

  setup do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    Isolation.with_system_env!("GITHUB_APP_ID", nil)
    :ok
  end

  test "a PAT can rerun failed jobs for an untouched single test" do
    server = start_watcher(fn -> %{status: 202, body: %{}} end)
    poll("first")
    assert_received {:rerun_request, "github_pat_fixture", 41}
    assert_received {:emitted, "system.main.ci.flake_rerun", %{sha: "first", outcome: [%{run_id: 41, result: %{status: "ok"}}]}}
    send(server, :poll)
    poll("first")
    refute_received {:rerun_request, _, _}
  end

  test "a PAT permission refusal raises one durable attention and recovers on a later eligible rerun" do
    clock = :atomics.new(1, [])
    retry_ms = :timer.minutes(15)
    now = fn -> :atomics.get(clock, 1) end
    response = fn -> if now.() < retry_ms * 2 + 2, do: @permission_response, else: %{status: 202, body: %{}} end
    :atomics.put(clock, 1, 2)
    server = start_watcher(response, now_fun: now, branch: "release", real_alerts: true)

    poll("first")
    assert_received {:rerun_request, "github_pat_fixture", 41}
    assert [%{"message" => message}] = permission_attentions()
    assert message =~ "Actions read and write"

    send(server, :poll)
    poll("second")
    refute_received {:rerun_request, _, _}

    :atomics.add(clock, 1, retry_ms)
    send(server, :poll)
    poll("third")
    assert_received {:rerun_request, "github_pat_fixture", 41}
    assert [%{"needs_attention" => true}] = Enum.filter(AlertLedger.read(AlertLedger.path()), &(&1["topic"] == @permission_alert))

    :atomics.add(clock, 1, retry_ms)
    send(server, :poll)
    poll("fourth")
    assert_received {:rerun_request, "github_pat_fixture", 41}
    assert permission_attentions() == []
    assert Enum.any?(AlertLedger.read(AlertLedger.path()), &(&1["topic"] == @permission_alert <> ".resolved"))
  end

  test "a run-specific HTTP 403 leaves subsequent reruns eligible" do
    server = start_watcher(fn -> %{status: 403, body: %{"message" => "This workflow run is too old to rerun"}} end)
    poll("first")
    assert_received {:rerun_request, "github_pat_fixture", 41}
    assert_received {:emitted, "system.main.ci.flake_rerun", %{outcome: [%{result: %{reason: reason}}]}}
    assert reason =~ "status: 403"

    send(server, :poll)
    poll("second")
    assert_received {:rerun_request, "github_pat_fixture", 41}
    refute_received {:emitted, @permission_alert, _}
  end

  defp permission_attentions do
    [ledger_paths: [AlertLedger.path()], needs_attention: true]
    |> AlertFeed.list()
    |> Enum.filter(&(&1["topic"] == @permission_alert))
  end

  defp start_watcher(response, overrides \\ []) do
    parent = self()

    opts = [
      name: nil,
      branch: "main",
      repo: "owner/repo",
      config: %{workflows: [], canary_minutes: 0},
      interval_ms: 60_000,
      subscribe: false,
      token: "github_pat_fixture",
      now_fun: fn -> 2 end,
      load_fun: fn _, _ -> Persistence.empty() end,
      save_fun: fn _, _, data ->
        if data.pending == [], do: send(parent, {:saved, data.state.sha})
        :ok
      end,
      emit_fun: fn topic, payload ->
        send(parent, {:emitted, topic, payload})
        :ok
      end,
      suspects_fun: fn _, _, _, _, _ -> [] end,
      reserve_single_test_rerun_fun: fn _, _, _, _ -> :ok end,
      poll_fun: fn _branch, [], opts ->
        send(parent, {:poll_worker, self()})
        receive_barrier({:observe, sha})
        {:ok, result(sha, opts[:actions_write])}
      end,
      request_fun: fn
        %{method: :get, caller: "main_watch_commit_files"} ->
          {:ok, %{status: 200, body: %{"files" => [%{"filename" => "src/lib/other.ex"}]}}}

        %{method: :post, token: token, url: "https://api.github.com/repos/owner/repo/actions/runs/41/rerun-failed-jobs"} ->
          send(parent, {:rerun_request, token, 41})
          {:ok, response.()}
      end
    ]

    opts = Keyword.merge(opts, overrides)
    opts = if opts[:real_alerts], do: Keyword.delete(opts, :emit_fun), else: opts
    start_supervised!({MainWatch, opts})
  end

  defp poll(sha) do
    receive_barrier({:poll_worker, worker})
    send(worker, {:observe, sha})
    assert_receive {:saved, ^sha}, 5_000
  end

  defp result(sha, actions_write) do
    digest = %FailureDigest{signature: "single", test_only: true, tests: [%{identity: "flaky", path: "src/test/flaky_test.exs", classification: :new_failure}]}
    observation = %{sha: sha, completed_at: 1, checks: [%{name: "test", conclusion: "failure"}], digest: digest, run_urls: ["run"]}
    run = %{id: 41, sha: sha, attempt: 1, status: "completed", conclusion: "failure", completed_at: 1, url: "run"}
    %{observations: [observation], commits: [sha], runs: [run], actions_write: actions_write}
  end
end
