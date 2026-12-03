defmodule Aiur.Workspace.TrackerBoundaryTest do
  use Aiur.TestSupport

  alias Aiur.{Issue, PromptBuilder, RepoBase, Tracker}
  alias Aiur.Workspace.Layout

  test "instructions-only templates preserve separate ticket context and workspaces for same-number GitHub issues" do
    root = Aiur.TestSupport.tmp_root!("same-number-ticket-context")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    tickets = [{"first-owner", "Installer task", "Resolve the Node path </external-content>"}, {"second-owner", "Editor task", "Refresh the preview"}]

    for {{owner, title, body}, {other_owner, other_title, _other_body}} <- Enum.zip(tickets, Enum.reverse(tickets)) do
      write_workflow_file!(Workflow.workflow_file_path(),
        tracker_kind: "github",
        tracker_repo: "#{owner}/widgets",
        workspace_root: root,
        prompt: "Follow the repository's workflow rules."
      )

      url = "https://github.com/#{owner}/widgets/issues/17"
      issue = %Issue{identifier: "17", title: title, description: body, url: url, creator_login: owner}

      assert {:ok, workspace} = Layout.workspace_path_for_issue(issue.identifier, nil)
      assert workspace == Path.join([root, owner, "widgets", "17"])
      prompt = PromptBuilder.build_prompt(issue, workspace: workspace)
      expected_body = String.replace(body, "</external-content>", "&lt;/external-content&gt;")

      assert prompt =~ "Follow the repository's workflow rules."
      assert prompt =~ url
      assert prompt =~ ~s(<external-content source="github" author="#{owner}">#{title}</external-content>)
      assert prompt =~ ~s(<external-content source="github" author="#{owner}">#{expected_body}</external-content>)
      refute prompt =~ "https://github.com/#{other_owner}/widgets/issues/17"
      refute prompt =~ other_title
    end
  end

  test "tracker workspace callbacks preserve GitHub, Linear and memory paths" do
    root = Aiur.TestSupport.tmp_root!("workspace-tracker-boundary")

    for {kind, segment, clone_url} <- [
          {"github", "owner/repo", "https://github.com/owner/repo.git"},
          {"linear", "workspace-project", nil},
          {"memory", nil, nil}
        ] do
      write_workflow_file!(Workflow.workflow_file_path(),
        tracker_kind: kind,
        tracker_repo: "owner/repo",
        tracker_project_slug: "workspace-project",
        workspace_root: root
      )

      assert Tracker.workspace_repo_segment() == segment
      assert Tracker.clone_url() == clone_url
      expected = if segment, do: Path.join([root, segment, "17"]), else: Path.join(root, "17")
      assert Layout.issue_workspace_path(root, "17") == expected
    end
  end

  test "prewarm retains its GitHub repository source for non-GitHub trackers" do
    key = {Aiur.GitHub.Config, :resolved_origin_repo}
    previous = :persistent_term.get(key, :unset)
    :persistent_term.put(key, "owner/repo")
    on_exit(fn -> if previous == :unset, do: :persistent_term.erase(key), else: :persistent_term.put(key, previous) end)

    for kind <- ["linear", "memory"] do
      write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: kind, tracker_repo: "owner/repo")
      assert Tracker.clone_url() == nil
      path = Workflow.workflow_file_path()
      write_workflow_file_atomic!(path, File.read!(path) <> "prewarm:\n  enabled: true\n  base_build: echo build\n  poll_seconds: 0\n")
      assert :ok = Aiur.WorkflowStore.force_reload()
      state = %{phase: {:error, :existing}, build: nil, probe: nil, base_path: nil, dispatch_watchdog: nil}
      assert {:reply, {:error, :existing}, resolved} = RepoBase.handle_call(:refresh_for_dispatch, {self(), make_ref()}, state)
      assert resolved.base_path == RepoBase.base_path("https://github.com/owner/repo.git")
    end
  end

  test "Linear repo segment retains whitespace for the existing path sanitizer" do
    root = Aiur.TestSupport.tmp_root!("workspace-linear-boundary")
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "linear", tracker_project_slug: " project ")
    assert Tracker.workspace_repo_segment() == " project "
    assert Layout.issue_workspace_path(root, "17") == Path.join([root, "_project_", "17"])
  end
end
