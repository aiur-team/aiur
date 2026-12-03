defmodule Aiur.Application.LocalMergeQueueChildrenTest do
  use ExUnit.Case, async: false

  alias Aiur.Application.{Children, ProjectChildren}
  alias Aiur.{LocalMergeQueue, Project, WorkflowStore}
  alias Aiur.Project.Context
  alias Aiur.TestSupport.WorkflowFiles

  setup do
    root = Aiur.TestSupport.tmp_root!("local-merge-reload")
    File.mkdir_p!(root)
    path = Path.join(root, "config")
    project = Project.from_machine_entry(%{repo: "owner/local-reload", config: path}, root)
    WorkflowFiles.write_workflow_file_atomic!(path, workflow())
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    %{project: project, path: path}
  end

  test "standalone GitHub supervision is wired before the queue is enabled", %{project: project} do
    Context.with_project(project, fn ->
      refute LocalMergeQueue.enabled?()

      opts = [interactive_cli?: false, headless?: true, dashboard?: false, github_tracker?: true, repository_services?: true]
      assert LocalMergeQueue in Children.child_specs(opts ++ [projects: []])
      refute LocalMergeQueue in Children.child_specs(opts ++ [projects: [project]])
    end)
  end

  test "a project queue picks up an enabled local queue after workflow reload", %{project: project, path: path} do
    owner = self()

    Context.with_project(project, fn ->
      start_in_project!(project, WorkflowStore)
      refute LocalMergeQueue.enabled?()
      assert LocalMergeQueue in ProjectChildren.specs(project, recording?: false)

      pid =
        start_in_project!(project, {
          LocalMergeQueue,
          interval_ms: 20,
          operational_fun: fn -> true end,
          observe_fun: fn _opts ->
            send(owner, :scan_started)
            {:ok, []}
          end
        })

      refute_receive :scan_started, 200

      WorkflowFiles.write_workflow_file_atomic!(path, workflow() <> local_queue())
      assert :ok = WorkflowStore.force_reload()
      assert LocalMergeQueue.enabled?()
      assert_receive :scan_started, 5_000
      assert GenServer.whereis(Project.via(LocalMergeQueue)) == pid
    end)
  end

  defp start_in_project!(project, child) do
    %{start: {module, function, args}} = spec = Supervisor.child_spec(child, [])
    start_supervised!(%{spec | start: {Context, :with_project, [project, fn -> apply(module, function, args) end]}})
  end

  defp workflow do
    """
    tracker:
      kind: github
      github:
        repo: owner/local-reload
    merge_policy:
      ci: external
    """
  end

  defp local_queue do
    """
      local_queue:
        runner: /bin/false
        gates:
          build:
            command: bin/build
    """
  end
end
