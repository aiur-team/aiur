defmodule Aiur.GitHub.PublicationModeTest do
  # `tracker.github.publication` (#5701): `agent` is the default rollout state
  # and must keep agents publishing exactly as before; `daemon` switches every
  # surface to daemon-owned publication.
  use Aiur.TestSupport

  alias Aiur.AgentEnvironment.TestRunIsolation
  alias Aiur.{AgentGitHubGuard, Issue}
  alias Aiur.AgentRunner.{MergePolicyPrompt, TurnPrompt}
  alias Aiur.AgentTools.{Catalog, Dispatch}
  alias Aiur.Config.Schema.Github
  alias Aiur.GitHub.AgentEnvironmentContributor
  alias Aiur.GitHub.Publication
  alias Aiur.GitHub.Publication.{Comment, Identity}

  @shared_prompt File.read!(Path.expand("../../../prompts/shared-agent-instructions.md", __DIR__))

  defp configure!(publication) do
    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "owner/repo",
      tracker_bot_account: "aiur-bot",
      tracker_publication: publication
    )
  end

  defp credential_file_env(workspace) do
    workspace
    |> AgentEnvironmentContributor.port_env([])
    |> List.keyfind(~c"AIUR_GITHUB_CREDENTIAL_FILE", 0)
  end

  test "the schema defaults to agent publication and rejects unknown modes" do
    assert %Github{}.publication == "agent"
    assert Github.changeset(%Github{}, %{"publication" => "daemon"}).valid?
    refute Github.changeset(%Github{}, %{"publication" => "orchestrator"}).valid?
  end

  describe "agent publication (default)" do
    setup do
      configure!(nil)
      :ok
    end

    test "agents are not offered aiur_publish and cannot call it" do
      refute "aiur_publish" in Catalog.names()

      response = Dispatch.execute("aiur_publish", %{"action" => "status"}, status_publisher: fn _ -> flunk("reached") end)
      assert response["success"] == false
    end

    test "agents get the credential file path the guards inject from" do
      assert {_, path} = credential_file_env("/work/aiur/1")
      assert List.to_string(path) == AgentGitHubGuard.agent_token_path()
      assert AgentEnvironmentContributor.hosted_credential_boundary() == :agent
      assert TestRunIsolation.remote_github_budget_exports() =~ "export AIUR_GITHUB_CREDENTIAL_FILE="
    end

    test "prompts keep the gh publication instructions" do
      shared = Aiur.PromptBuilder.shared_prompt_for(@shared_prompt, false)
      assert shared =~ "Your GitHub credential comes from `GITHUB_TOKEN`"
      refute shared =~ "aiur_publish"
      refute shared =~ "publication:"

      review = MergePolicyPrompt.agent_review_instructions(%{fix_up_to_priority: 1, always_human_paths: []})
      assert review =~ "gh pr review <N> --comment --body-file <file>"
      refute review =~ "aiur_publish"
    end

    test "remote workers still receive the credential file" do
      script = AgentGitHubGuard.remote_install_script("/work/aiur/remote", token: "remote-bot-pat", remote_host: "worker-1")
      assert script =~ "remote-bot-pat"
      assert script =~ "chmod 600"
    end

    test "continuation prompts do not inject the daemon-read workpad" do
      prompt = TurnPrompt.build_turn_prompt(workpad_issue(), [workpad_reader: fn _ -> "## Agent Workpad\n\nResume this work." end], 1, nil)
      refute prompt =~ "Existing Agent Workpad"
    end
  end

  describe "daemon publication" do
    setup do
      configure!("daemon")
      :ok
    end

    test "agents are offered aiur_publish" do
      assert "aiur_publish" in Catalog.names()
    end

    test "agents get no credential path" do
      assert {_, false} = credential_file_env("/work/aiur/1")
      assert AgentEnvironmentContributor.hosted_credential_boundary() == :daemon
      exports = TestRunIsolation.remote_github_budget_exports()
      assert exports =~ "unset AIUR_GITHUB_CREDENTIAL_FILE"
      refute exports =~ "export AIUR_GITHUB_CREDENTIAL_FILE"
    end

    test "prompts route publication through aiur_publish" do
      shared = Aiur.PromptBuilder.shared_prompt_for(@shared_prompt, true)
      assert shared =~ "Your workspace has no GitHub credential."
      refute shared =~ "Your GitHub credential comes from `GITHUB_TOKEN`"
      refute shared =~ "publication:"

      review = MergePolicyPrompt.agent_review_instructions(%{fix_up_to_priority: 1, always_human_paths: []})
      assert review =~ "`aiur_publish` action `review`"
      refute review =~ "gh pr review"
    end

    test "remote installs remove the credential and never embed a token" do
      script = AgentGitHubGuard.remote_install_script("/work/aiur/remote", token: "remote-bot-pat", remote_host: "worker-1")
      refute script =~ "remote-bot-pat"
      assert script =~ "legacy agent GitHub credential could not be removed"
    end

    test "continuation prompts include the daemon-read workpad" do
      prompt = TurnPrompt.build_turn_prompt(workpad_issue(), [workpad_reader: fn _ -> "## Agent Workpad\n\nResume this work." end], 1, nil)
      assert prompt =~ "Existing Agent Workpad"
      assert prompt =~ "Resume this work."
    end
  end

  # P2 on #8608: publication must not write as the App installation token,
  # which is a ruleset bypass actor. `Token.token/0` prefers the resolved
  # daemon token; publication must take the machine-user `GITHUB_TOKEN`.
  test "publication writes with the machine-user PAT, not the resolved daemon token" do
    key = {Aiur.GitHub.Access.Token, :resolved_token}
    previous_term = :persistent_term.get(key, :unset)
    previous_env = System.get_env("GITHUB_TOKEN")
    :persistent_term.put(key, "daemon-installation-token")
    System.put_env("GITHUB_TOKEN", "machine-user-pat")

    on_exit(fn ->
      if previous_term == :unset, do: :persistent_term.erase(key), else: :persistent_term.put(key, previous_term)
      restore_env("GITHUB_TOKEN", previous_env)
    end)

    assert Identity.daemon_token([]) == {:ok, "machine-user-pat"}
  end

  # Operator decision 2026-12-04: publication never selects the bypass-actor
  # App token. With no machine-user PAT, a comment write must refuse rather
  # than let `Access.require_token/1` fall back to `Token.token/0`.
  test "comment publication refuses instead of falling back to the App token" do
    key = {Aiur.GitHub.Access.Token, :resolved_token}
    previous_term = :persistent_term.get(key, :unset)
    previous_env = Map.new(~w(GITHUB_TOKEN GH_TOKEN), &{&1, System.get_env(&1)})
    :persistent_term.put(key, "app-installation-token")
    System.delete_env("GITHUB_TOKEN")
    System.delete_env("GH_TOKEN")

    on_exit(fn ->
      if previous_term == :unset, do: :persistent_term.erase(key), else: :persistent_term.put(key, previous_term)
      Enum.each(previous_env, fn {name, value} -> restore_env(name, value) end)
    end)

    request_fun = fn request -> send(self(), {:github_request, request.token}) && {:ok, %{status: 500, body: %{}}} end

    assert Publication.write_comment(%{identifier: "17"}, %{"body" => "## Agent Workpad"},
             ownership_enabled?: false,
             request_fun: request_fun
           ) == {:error, :daemon_credential_unavailable}

    refute_received {:github_request, _token}
  end

  # A multi-credential pool re-signs unpinned requests with its top-ranked
  # credential, the App installation token. Publication must pin the PAT.
  test "comment publication pins the machine-user PAT against pool re-signing" do
    write_workflow_file!(Workflow.workflow_file_path(), tracker_kind: "github", tracker_repo: "test-org/test-repo", tracker_bot_account: "aiur-bot")
    comment = %{"id" => 1, "body" => "## Agent Workpad", "issue_url" => "https://api.github.com/repos/test-org/test-repo/issues/17", "user" => %{"login" => "aiur-bot"}}

    request_fun = fn request ->
      send(self(), {:github_request, request[:credential_pinned?], request.token})
      {:ok, %{status: if(request.method == :get, do: 200, else: 201), body: if(request.method == :get, do: [], else: comment)}}
    end

    Publication.write_comment(%{identifier: "17"}, %{"body" => "## Agent Workpad"},
      ownership_enabled?: false,
      daemon_token: "machine-user-pat",
      request_fun: request_fun
    )

    assert_received {:github_request, true, "machine-user-pat"}
    refute_received {:github_request, nil, _token}
  end

  # Under App auth `daemon_account/0` is the App bot, but publication writes
  # with the machine-user PAT, so GitHub records `bot_account` as the author.
  test "comment writes accept the machine-user author under App auth" do
    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "github",
      tracker_repo: "test-org/test-repo",
      tracker_bot_account: "aiur-bot",
      tracker_github_app_account: "aiur-app[bot]",
      tracker_publication: "daemon"
    )

    issue_url = "https://api.github.com/repos/test-org/test-repo/issues/17"
    body = "## Agent Workpad\n\nNext step."

    comment = %{
      "id" => 42,
      "body" => body,
      "issue_url" => issue_url,
      "html_url" => "https://github.com/test-org/test-repo/issues/17#issuecomment-42",
      "user" => %{"login" => "aiur-bot"}
    }

    request_fun = fn
      %{method: :patch} -> {:ok, %{status: 200, body: comment}}
      %{method: :get} -> {:ok, %{status: 200, body: comment}}
    end

    assert {:ok, %{"id" => 42}} = Comment.write("17", body, 42, token: "machine-user-pat", request_fun: request_fun)
  end

  defp workpad_issue do
    identity = %Aiur.TrackerIdentity{status: :joinable, kind: :github, owner: "test-org", repository: "test-repo", identifier: "1091"}
    %Issue{id: "1091", identifier: "1091", tracker_identity: identity, title: "Fetch graph", state: "rework"}
  end
end
