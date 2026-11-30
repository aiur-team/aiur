defmodule Aiur.MainWatch.PatRerunTest do
  use Aiur.TestSupport
  alias Aiur.CI.FailureDigest
  alias Aiur.MainWatch
  alias Aiur.MainWatch.Persistence
  alias Aiur.TestSupport.Isolation

  setup do
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "owner/repo")
    Isolation.with_system_env!("GITHUB_APP_ID", nil)
    :ok
  end

  test "a PAT can rerun failed jobs for an untouched single test" do
    server = start_watcher(202)
    poll("first")
    assert_received {:rerun_request, "github_pat_fixture", 41}
    assert_received {:emitted, "system.main.ci.flake_rerun", %{sha: "first", outcome: [%{run_id: 41, result: %{status: "ok"}}]}}
    send(server, :poll)
    poll("first")
    refute_received {:rerun_request, _, _}
  end

  test "a forbidden PAT rerun raises one attention and stops further reruns" do
    server = start_watcher(403)
    poll("first")
    assert_received {:rerun_request, "github_pat_fixture", 41}

    assert_received {:emitted, "system.main.ci.flake_rerun", %{sha: "first", outcome: [%{run_id: 41, result: %{status: "error", reason: ":actions_write_unavailable"}}]}}

    send(server, :poll)
    poll("second")
    refute_received {:rerun_request, _, _}
    refute_received {:emitted, "system.main.ci.flake_rerun", _}
  end

  defp start_watcher(status) do
    parent = self()

    start_supervised!(
      {MainWatch,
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
       poll_fun: fn "main", [], opts ->
         send(parent, {:poll_worker, self()})
         receive_barrier({:observe, sha})
         {:ok, result(sha, opts[:actions_write])}
       end,
       request_fun: fn
         %{method: :get, caller: "main_watch_commit_files"} ->
           {:ok, %{status: 200, body: %{"files" => [%{"filename" => "src/lib/other.ex"}]}}}

         %{method: :post, token: token, url: "https://api.github.com/repos/owner/repo/actions/runs/41/rerun-failed-jobs"} ->
           send(parent, {:rerun_request, token, 41})
           {:ok, %{status: status, body: %{}}}
       end}
    )
  end

  defp poll(sha) do
    receive_barrier({:poll_worker, worker})
    send(worker, {:observe, sha})
    receive_barrier({:saved, observed_sha})
    assert observed_sha == sha
  end

  defp result(sha, actions_write) do
    digest = %FailureDigest{signature: "single", test_only: true, tests: [%{identity: "flaky", path: "src/test/flaky_test.exs", classification: :new_failure}]}
    observation = %{sha: sha, completed_at: 1, checks: [%{name: "test", conclusion: "failure"}], digest: digest, run_urls: ["run"]}
    run = %{id: 41, sha: sha, attempt: 1, status: "completed", conclusion: "failure", completed_at: 1, url: "run"}
    %{observations: [observation], commits: [sha], runs: [run], actions_write: actions_write}
  end
end
