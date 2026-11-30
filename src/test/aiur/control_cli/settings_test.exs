defmodule Aiur.ControlCLI.SettingsTest do
  use Aiur.TestSupport

  import ExUnit.CaptureIO

  alias Aiur.ClientTokens
  alias Aiur.Config.Overrides
  alias Aiur.ControlCall
  alias Aiur.Workflow
  alias Aiur.Workspace.Ownership.Store, as: WorkspaceOwnershipStore

  @caller ~s(caller_cwd: "/operator/runtime-settings", caller_agent_workspace_env: "")

  setup do
    root = Path.dirname(Workflow.workflow_file_path())
    previous_root = Application.get_env(:aiur, :dashboard_secret_root)
    previous_token_path = Application.get_env(:aiur, :client_tokens_path)
    Application.put_env(:aiur, :dashboard_secret_root, root)
    Application.put_env(:aiur, :client_tokens_path, Path.join(root, "settings-tokens.json"))
    previous_instance = System.get_env("AIUR_INSTANCE_KEY")
    System.put_env("AIUR_INSTANCE_KEY", "settings-cli-test-#{System.unique_integer([:positive])}")
    {:ok, path} = Overrides.path()

    on_exit(fn ->
      Aiur.TestCleanup.rm_rf!(Path.dirname(path))
      restore_app_env(:dashboard_secret_root, previous_root)
      restore_app_env(:client_tokens_path, previous_token_path)

      if previous_instance,
        do: System.put_env("AIUR_INSTANCE_KEY", previous_instance),
        else: System.delete_env("AIUR_INSTANCE_KEY")
    end)

    {:ok, token} = ClientTokens.create("settings-operator", "write", categories: ["config"])
    %{token: token}
  end

  test "set and list expose the stored value and provenance", %{token: token} do
    output = capture_io(fn -> set_with_token("agent.max_concurrent_builds", "2", token) end)
    assert output =~ "agent.max_concurrent_builds set to 2 (live; revision 1)"
    assert output =~ "__AIUR_CONTROL_EXIT__:0"

    json_output = capture_io(fn -> Aiur.AgentControlCLI.list_settings(json: true) end)
    [json_line | _markers] = String.split(json_output, "\n", trim: true)
    assert [%{"key" => "agent.max_concurrent_builds", "source" => "override", "value" => 2, "actor" => "token:settings-operator"}] = Jason.decode!(json_line)

    human_output = capture_io(fn -> Aiur.AgentControlCLI.list_settings() end)
    assert human_output =~ "agent.max_concurrent_builds=2 source=override revision=1 actor=token:settings-operator"
    assert human_output =~ " set_at="
    assert human_output =~ " build="
    assert human_output =~ " applies=live"

    unset_output = capture_io(fn -> unset_with_token("agent.max_concurrent_builds", token) end)
    assert unset_output =~ "override removed; YAML value will apply live"
    assert capture_io(fn -> Aiur.AgentControlCLI.list_settings(json: true) end) =~ "[]"
  end

  test "an unknown setting returns an application failure", %{token: token} do
    output = capture_io(fn -> set_with_token("agent.max_concurrent_buildz", "2", token) end)
    assert output =~ "__AIUR_CONTROL_EXIT__:1"
    assert output =~ "unknown setting on this build"
  end

  test "invalid JSON returns an application failure", %{token: token} do
    output = capture_io(fn -> set_with_token("agent.max_concurrent_builds", "not-json", token) end)
    assert output =~ "__AIUR_CONTROL_EXIT__:1"
    assert output =~ "setting value must be JSON"
  end

  test "a schema-invalid value returns the schema failure", %{token: token} do
    output = capture_io(fn -> set_with_token("agent.routing", ~s({"bad":true}), token) end)
    assert output =~ "__AIUR_CONTROL_EXIT__:1"
    assert output =~ "agent.routing"
  end

  test "a local mutation with a valid bearer still requires its caller cwd", %{token: token} do
    expression = ~s|Aiur.AgentControlCLI.set_setting("agent.max_concurrent_builds", "2", caller_agent_workspace_env: "")|
    output = capture_io(fn -> ControlCall.run_local(expression, token) end)
    assert output =~ "require caller context from the aiur CLI"
    assert output =~ "__AIUR_CONTROL_EXIT__:1"
    assert {:ok, []} = Overrides.list()
  end

  test "a remote caller without a cwd must still pass the workspace check", %{token: token} do
    workspace_root = Path.join(Path.dirname(Workflow.workflow_file_path()), "custom-agent-root")
    :ok = write_workflow_file!(Workflow.workflow_file_path(), workspace_root: workspace_root)
    caller = "caller_agent_workspace_env: #{inspect(Path.join(workspace_root, "repo/5969"))}"
    expression = ~s|Aiur.AgentControlCLI.set_setting("agent.max_concurrent_builds", "2", #{caller})|
    assert {:ok, call} = ControlCall.parse(expression, remote: true)
    assert {:ok, output} = ControlCall.run(call, 1_000, "token:settings-operator", token)
    assert output =~ "__AIUR_CONTROL_EXIT__:1"
    assert output =~ "runtime setting changes are blocked inside agent workspaces"
    assert {:ok, []} = Overrides.list()
  end

  test "configured non-default agent workspaces cannot persist or remove overrides", %{token: token} do
    workspace_root = Path.join(Path.dirname(Workflow.workflow_file_path()), "custom-agent-root")
    workspace = Path.join([workspace_root, "owner", "repo", "5969"])
    :ok = write_workflow_file!(Workflow.workflow_file_path(), workspace_root: workspace_root)
    cwd_context = ~s|caller_cwd: #{inspect(workspace)}, caller_agent_workspace_env: ""|
    env_context = ~s|caller_cwd: "/operator/runtime-settings", caller_agent_workspace_env: #{inspect(workspace)}|
    key = "agent.max_concurrent_builds"

    for caller <- [cwd_context, env_context] do
      output = capture_io(fn -> set_with_token(key, "2", token, caller) end)
      assert output =~ "__AIUR_CONTROL_EXIT__:1"
      assert output =~ "runtime setting changes are blocked inside agent workspaces"
      assert {:ok, []} = Overrides.list()
    end

    capture_io(fn -> set_with_token(key, "2", token) end)
    output = capture_io(fn -> unset_with_token(key, token, cwd_context) end)
    assert output =~ "__AIUR_CONTROL_EXIT__:1"
    assert output =~ "runtime setting changes are blocked inside agent workspaces"
    assert {:ok, [%{key: ^key, value: 2}]} = Overrides.list()
  end

  test "a live ownership workspace outside the configured root is refused", %{token: token} do
    live_workspace = "/external/live-agent-workspace/5969"
    assert :ok = WorkspaceOwnershipStore.put("settings-cli-live-workspace", %{host_lock: %{workspace: live_workspace}})
    on_exit(fn -> WorkspaceOwnershipStore.delete("settings-cli-live-workspace") end)

    caller = ~s|caller_cwd: "#{live_workspace}/repo", caller_agent_workspace_env: ""|
    output = capture_io(fn -> set_with_token("agent.max_concurrent_builds", "2", token, caller) end)
    assert output =~ "__AIUR_CONTROL_EXIT__:1"
    assert output =~ "runtime setting changes are blocked inside agent workspaces"
    assert {:ok, []} = Overrides.list()
  end

  test "legacy mutation arities still require caller context with a valid bearer", %{token: token} do
    for expression <- [
          ~s|Aiur.AgentControlCLI.set_setting("agent.max_concurrent_builds", "2")|,
          ~s|Aiur.AgentControlCLI.unset_setting("agent.max_concurrent_builds")|,
          ~s|Aiur.AgentControlCLI.unset_setting("agent.max_concurrent_builds", caller_cwd: "", caller_agent_workspace_env: "")|
        ] do
      output = capture_io(fn -> ControlCall.run_local(expression, token) end)
      assert output =~ "__AIUR_CONTROL_EXIT__:1"
      assert output =~ "require caller context from the aiur CLI"
    end

    assert {:ok, []} = Overrides.list()
  end

  test "missing instance identity returns a named application failure", %{token: token} do
    System.delete_env("AIUR_INSTANCE_KEY")

    output = capture_io(fn -> set_with_token("agent.max_concurrent_builds", "2", token) end)
    assert output =~ "__AIUR_CONTROL_EXIT__:1"
    assert output =~ "runtime settings require a valid AIUR_INSTANCE_KEY (instance_key_missing)"
  end

  test "caller path evidence alone cannot authorize a direct settings call", %{token: token} do
    forged = [caller_cwd: "/operator/runtime-settings", caller_agent_workspace_env: ""]
    key = "agent.max_concurrent_builds"

    capture_io(:stderr, fn ->
      assert capture_io(fn -> Aiur.AgentControlCLI.set_setting(key, "2", forged) end) =~ "__AIUR_CONTROL_EXIT__:1"
    end)

    assert {:ok, []} = Overrides.list()
    assert capture_io(fn -> set_with_token(key, "2", token) end) =~ "__AIUR_CONTROL_EXIT__:0"

    capture_io(:stderr, fn ->
      assert capture_io(fn -> Aiur.AgentControlCLI.unset_setting(key, forged) end) =~ "__AIUR_CONTROL_EXIT__:1"
    end)

    assert {:ok, [%{key: ^key, value: 2}]} = Overrides.list()
  end

  test "invalid, read-only and agent-scoped token credentials cannot change overrides", %{token: operator_token} do
    assert {:ok, read_token} = ClientTokens.create("settings-reader", "read")
    assert {:ok, agent_token} = ClientTokens.create("settings-agent", "write", categories: ["agents"])
    key = "agent.max_concurrent_builds"
    assert capture_io(fn -> set_with_token(key, "2", operator_token) end) =~ "__AIUR_CONTROL_EXIT__:0"

    for token <- ["invalid", read_token, agent_token] do
      for execute <- [
            fn -> set_with_token(key, "3", token) end,
            fn -> set_with_token(key, "not-json", token) end,
            fn -> unset_with_token(key, token) end
          ] do
        output = capture_io(execute)
        assert output =~ "require an operator client token"
        assert output =~ "__AIUR_CONTROL_EXIT__:1"
      end

      assert {:ok, [%{key: ^key, value: 2}]} = Overrides.list()
    end
  end

  defp set_with_token(key, value, token, caller \\ @caller) do
    ControlCall.run_local(~s|Aiur.AgentControlCLI.set_setting(#{inspect(key)}, #{inspect(value)}, #{caller})|, token)
  end

  defp unset_with_token(key, token, caller \\ @caller) do
    ControlCall.run_local(~s|Aiur.AgentControlCLI.unset_setting(#{inspect(key)}, #{caller})|, token)
  end

  defp restore_app_env(key, nil), do: Application.delete_env(:aiur, key)
  defp restore_app_env(key, value), do: Application.put_env(:aiur, key, value)
end
