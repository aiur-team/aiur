defmodule Aiur.Retention.ClosedTicketsTest do
  use Aiur.TestSupport

  import Aiur.WipPreservationFixtures, only: [runtime_state_dir!: 1]

  alias Aiur.{Config, Retention, Workflow}
  alias Aiur.TestSupport.WorkflowYaml
  alias Aiur.Workspace.{HostLock, Layout}

  @moduletag :real_proc
  @repo "test-retention/workspaces"

  setup :runtime_state_dir!

  test "apply trashes only old idle closed workspaces without open PRs", %{test_root: root, state_dir: state} do
    settings = configure!(root)
    now = DateTime.utc_now()
    old = now |> DateTime.add(-172_800, :second) |> DateTime.to_naive() |> NaiveDateTime.to_erl()
    parent = self()

    workspaces = Map.new(1..11, fn id -> {id, checkout!(settings.workspace.root, id, old)} end)
    File.touch!(Path.join(workspaces[4], "nested/output"))
    port = Port.open({:spawn_executable, System.find_executable("cat")}, [:binary, cd: String.to_charlist(workspaces[3])])
    Port.command(port, "busy\n")
    assert_receive {^port, {:data, "busy\n"}}, 1_000
    {:os_pid, busy_pid} = Port.info(port, :os_pid)
    {:ok, lock} = HostLock.acquire(workspaces[6], "6")

    opts = [
      settings: settings,
      now: now,
      # Keep the real CWD/port checks isolated from unrelated host processes.
      list_processes: fn -> {:ok, [Integer.to_string(busy_pid)]} end,
      logs_root: Path.join(root, "logs"),
      prewarm_root: Path.join(root, "repo-state"),
      github_opts: [token: "test-token", request_fun: &github_response(&1, parent)]
    ]

    try do
      assert {:ok, report} = Retention.apply(opts)
      assert Enum.any?(report.candidates, &(&1.path == workspaces[1] and &1.rule == :closed_ticket_workspace and &1.bytes > 0))
      for id <- [2, 3, 4, 5, 7, 8, 9, 11], do: refute(Enum.any?(report.candidates, &(&1.path == workspaces[id])))
      assert_received {:github_request, "retention_closed_issues", "/repos/" <> _}
      assert_received {:github_request, "retention_closed_issues", "/repos/" <> _}
      assert_received {:github_request, "retention_open_pull_requests", "/graphql"}
      assert_received {:github_request, "retention_open_issues", "/repos/" <> _}
      assert_received {:github_request, "retention_open_pull_requests", "/graphql"}
      refute_received {:github_request, _, _}
      refute File.exists?(workspaces[1])

      assert [retained] = Path.wildcard(Path.join(state, "trash/**/1-*/workspace/nested/output"))
      assert File.read!(retained) == "saved output"

      for id <- 2..11, do: assert(File.read!(Path.join(workspaces[id], "nested/output")) == "saved output")
    after
      HostLock.release(lock)
      Port.close(port)
    end
  end

  defp github_response(%{caller: "retention_open_pull_requests", body: %{"query" => query}}, parent) do
    assert query =~ "closingIssuesReferences"
    send(parent, {:github_request, "retention_open_pull_requests", "/graphql"})

    nodes = [pull("aiur/5-open-pr"), pull("custom", "Closes #7\n\nRefs #9"), pull("development-link", "", [11])]
    page = %{"nodes" => nodes, "pageInfo" => %{"hasNextPage" => false}}
    {:ok, %{status: 200, body: %{"data" => %{"repository" => %{"pullRequests" => page}}}}}
  end

  defp github_response(%{caller: caller, url: url}, parent) do
    uri = URI.parse(url)
    send(parent, {:github_request, caller, uri.path})

    case {Path.basename(uri.path), URI.decode_query(uri.query)} do
      {"issues", %{"state" => "closed", "page" => "2"}} ->
        {:ok, %{status: 200, body: [closed_issue(6), closed_issue(7), closed_issue(9), closed_issue(10), closed_issue(11), Map.put(closed_issue(8), "pull_request", %{})]}}

      {"issues", %{"state" => "closed"}} ->
        next = url <> "&page=2"
        {:ok, %{status: 200, body: Enum.map([1, 3, 4, 5], &closed_issue/1), headers: [{"link", "<#{next}>; rel=\"next\""}]}}

      {"issues", %{"state" => "open"}} ->
        # Ticket 10 was reopened during the candidate scan.
        {:ok, %{status: 200, body: [%{"number" => 10, "state" => "open"}]}}
    end
  end

  defp pull(branch, body \\ "", linked \\ []) do
    nodes = Enum.map(linked, &%{"number" => &1, "repository" => %{"nameWithOwner" => @repo}})
    %{"headRefName" => branch, "body" => body, "closingIssuesReferences" => %{"nodes" => nodes, "pageInfo" => %{"hasNextPage" => false}}}
  end

  defp closed_issue(number), do: %{"number" => number, "state" => "closed"}

  defp configure!(root) do
    {workflow, _prompt} = WorkflowYaml.workflow_content(tracker_kind: "github", tracker_repo: @repo, workspace_root: Path.join(root, "workspaces"))

    config =
      workflow <>
        """
        retention:
          enabled: true
          mode: apply
          log_days: 0
        """

    write_workflow_file_atomic!(Workflow.workflow_file_path(), config)
    assert :ok = Aiur.WorkflowStore.force_reload()
    Config.settings!()
  end

  defp checkout!(root, id, old) do
    workspace = Layout.issue_workspace_path(root, Integer.to_string(id))
    nested = Path.join(workspace, "nested")
    output = Path.join(nested, "output")
    File.mkdir_p!(nested)
    File.write!(output, "saved output")
    Enum.each([output, nested, workspace], &File.touch!(&1, old))
    workspace
  end
end
