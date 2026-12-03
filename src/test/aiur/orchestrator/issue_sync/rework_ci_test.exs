defmodule Aiur.Orchestrator.IssueSync.ReworkCITest do
  use Aiur.TestSupport

  alias Aiur.GitHub.Client, as: GitHubClient
  alias Aiur.Orchestrator.{IssueSync, State}

  @repo "test-org/rework-ci-fixture"
  @head String.duplicate("a", 40)

  test "polling a ticket into rework leaves its current CI running" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: @repo)
    token = System.get_env("GITHUB_TOKEN")
    on_exit(fn -> restore_env("GITHUB_TOKEN", token) end)
    System.put_env("GITHUB_TOKEN", "test-gh-token")
    stub_actions()
    assert {:ok, %{"number" => 42, "head" => %{"sha" => @head}}} = GitHubClient.fetch_open_pull_request_for_branch("11")

    issue = %Issue{id: "11", identifier: "11", state: "human-review"}
    state = sync(%State{}, issue)
    existing_tasks = Task.Supervisor.children(Aiur.TaskSupervisor)
    state = sync(state, %{issue | state: "rework"})

    # The retired hook started a supervised task before returning from the transition.
    for pid <- Task.Supervisor.children(Aiur.TaskSupervisor) -- existing_tasks do
      assert :ok = Aiur.TestSupport.await_process_down(pid)
    end

    assert %{"11" => %Issue{state: "rework"}} = state.last_polled_issues
    refute_received {:actions_cancel, 81}
  end

  defp stub_actions do
    test = self()
    keys = [:github_transport_test_options, :ci_approval_store_path]
    previous = Enum.map(keys, &{&1, Application.fetch_env(:aiur, &1)})
    on_exit(fn -> Aiur.TestSupport.restore_app_env(previous) end)
    Application.put_env(:aiur, :ci_approval_store_path, Path.join(Path.dirname(Workflow.workflow_file_path()), "ci-approval.json"))

    plug = fn conn ->
      case {conn.method, conn.request_path} do
        {"GET", "/repos/#{@repo}/pulls"} ->
          Req.Test.json(conn, [%{"number" => 42, "head" => %{"ref" => "aiur/11-fixture", "sha" => @head}}])

        {"GET", "/repos/#{@repo}/actions/runs"} ->
          Req.Test.json(conn, %{"workflow_runs" => [%{"id" => 81, "name" => "ci", "status" => "in_progress", "head_sha" => @head}]})

        {"POST", "/repos/#{@repo}/actions/runs/81/cancel"} ->
          send(test, {:actions_cancel, 81})
          Plug.Conn.send_resp(conn, 202, "")

        _ ->
          Plug.Conn.send_resp(conn, 404, "")
      end
    end

    Application.put_env(:aiur, :github_transport_test_options, plug: plug)
  end

  defp sync(state, issue),
    do:
      IssueSync.sync_polled_issue_state(
        state,
        [issue],
        fn _ -> {:ok, []} end,
        fn _, _ -> :ok end,
        MapSet.new(["done"]),
        fn _ -> :ok end,
        fn _, _ -> :ok end
      )
end
