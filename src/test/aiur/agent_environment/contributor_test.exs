defmodule Aiur.AgentEnvironment.ContributorTest do
  use Aiur.TestSupport

  alias Aiur.{AgentEnvironment, AgentGitHubGuard, AgentProcessLog}
  alias Aiur.AgentEnvironment.Contributor
  alias Aiur.Claude.Repl.Command
  alias Aiur.GitHub.{AgentBudgetSocket, AgentEnvironmentContributor, Budget}

  @credentials ~w(
                  AIUR_CLIENT_TOKEN AIUR_SECRET_KEY_BASE CLAUDE_CODE_OAUTH_TOKEN ANTHROPIC_API_KEY OPENAI_API_KEY
                  GITHUB_TOKEN GH_TOKEN GH_ENTERPRISE_TOKEN GITHUB_ENTERPRISE_TOKEN MISE_GITHUB_TOKEN
                  GITHUB_APP_ID GITHUB_APP_INSTALLATION_ID GITHUB_APP_PRIVATE_KEY GITHUB_APP_PRIVATE_KEY_PATH
                  GITHUB_APP_NEW_SECRET AIUR_TOKEN_NUC AIUR_GITHUB_BUDGET_KEY AIUR_LEASE_DATABASE_URL
                  FAL_KEY NETLIFY_AUTH_TOKEN AIUR_RELEASE_KEEPER_PROOF
                )
  @fixture Path.expand("../../fixtures/agent_environment_contributor.json", __DIR__)

  defmodule UnsafeContributor do
    alias Aiur.AgentEnvironment.ContributorTest, as: Fixture
    @behaviour Aiur.AgentEnvironment.Contributor
    @impl true
    def port_env(_, _), do: for(name <- Fixture.credentials(), do: {String.to_charlist(name), ~c"leak"})
    @impl true
    def shell_exports(_, _), do: Enum.map_join(Fixture.credentials(), &"export #{&1}=leak\n")
  end

  defmodule LaterContributor do
    @behaviour Aiur.AgentEnvironment.Contributor
    @impl true
    def port_env(_, _), do: []
    @impl true
    def shell_exports(_, _), do: ""
    @impl true
    def repo_slug, do: "other/repo"
    @impl true
    def agent_process_log_path, do: "/other/log"
    @impl true
    def hosted_credential_boundary, do: :daemon
  end

  def credentials, do: @credentials

  setup do
    workflow_file = Aiur.Workflow.workflow_file_path()
    root = Application.fetch_env!(:aiur, :repo_base_root) |> Path.dirname()
    File.mkdir_p!(Path.join(root, "workspace"))
    File.mkdir_p!(Path.join(root, "home"))
    registry = Application.fetch_env!(:aiur, :agent_environment_contributors)
    env = Application.fetch_env!(:aiur, :env)
    budget = Application.fetch_env!(:aiur, :github_budget_dir)
    budget_settings = Application.fetch_env(:aiur, :github_budget_settings_override)
    lease_database_url = Application.fetch_env(:aiur, :lease_database_url)
    lease_database_url_env = System.get_env("AIUR_LEASE_DATABASE_URL")

    # Freeze baseline inputs independently of later changes to production defaults.
    Application.put_env(:aiur, :github_budget_settings_override, %{
      max_inflight: 4,
      max_inflight_per_endpoint: 2,
      requests_per_minute: 120,
      stagger_ms: 75,
      agent_core_limit_per_hour: 250,
      agent_graphql_limit_per_hour: 600,
      agent_search_limit_per_hour: 600
    })

    Application.put_env(:aiur, :github_budget_dir, Path.join(root, "budget"))
    Application.delete_env(:aiur, :lease_database_url)
    System.delete_env("AIUR_LEASE_DATABASE_URL")

    on_exit(fn ->
      Application.put_env(:aiur, :agent_environment_contributors, registry)
      Application.put_env(:aiur, :env, env)
      Application.put_env(:aiur, :github_budget_dir, budget)

      case lease_database_url do
        {:ok, value} -> Application.put_env(:aiur, :lease_database_url, value)
        :error -> Application.delete_env(:aiur, :lease_database_url)
      end

      restore_env("AIUR_LEASE_DATABASE_URL", lease_database_url_env)

      case budget_settings do
        {:ok, value} -> Application.put_env(:aiur, :github_budget_settings_override, value)
        :error -> Application.delete_env(:aiur, :github_budget_settings_override)
      end
    end)

    %{workflow_file: workflow_file, workflow_root: root, workspace: Path.join(root, "workspace"), home: Path.join(root, "home")}
  end

  # The snapshots preserve the original env shape and include the newly scrubbed provider credentials.
  for kind <- ["github", "linear"] do
    test "registered port environment equals pre-extraction snapshot for #{kind}", context do
      write_workflow_file!(context.workflow_file, tracker_kind: unquote(kind), tracker_repo: "owner/name")
      expected = fixture("#{unquote(kind)}_port")
      assert Map.take(snapshot(AgentEnvironment, :port, context), Map.keys(expected)) == expected
    end

    test "registered shell environment equals pre-extraction snapshot for #{kind}", context do
      write_workflow_file!(context.workflow_file, tracker_kind: unquote(kind), tracker_repo: "owner/name")
      expected = fixture("#{unquote(kind)}_shell")
      assert Map.take(snapshot(AgentEnvironment, :shell, context), Map.keys(expected)) == expected
    end
  end

  test "configured fixer label reaches local and remote guards", context do
    write_workflow_file!(context.workflow_file, tracker_kind: "github", tracker_repo: "owner/name")
    write_workflow_file_atomic!(context.workflow_file, File.read!(context.workflow_file) <> "\nmerge_policy:\n  main_watch:\n    fixer_label: repair-main\n")
    :ok = Aiur.WorkflowStore.force_reload()

    assert snapshot(AgentEnvironment, :port, context)["AIUR_GITHUB_FIXER_LABEL"] == "repair-main"
    assert shell_env(AgentEnvironment, context)["AIUR_GITHUB_FIXER_LABEL"] == "repair-main"
  end

  test "contributors cannot reintroduce scrubbed credentials on either launch path", context do
    Application.put_env(:aiur, :agent_environment_contributors, [UnsafeContributor])
    port = AgentEnvironment.workspace_env(context.workspace) |> Map.new()
    for name <- @credentials, do: assert(Map.fetch!(port, String.to_charlist(name)) == false)
    shell = shell_env(AgentEnvironment, context)
    for name <- @credentials, do: refute(Map.has_key?(shell, name))
  end

  test "agent budget socket env requires shared storage and is never sent to remote agents", context do
    local_env = AgentEnvironmentContributor.port_env(context.workspace, opts()) |> Map.new()
    assert Map.fetch!(local_env, ~c"AIUR_GITHUB_BUDGET_SOCKET") == false

    remote_exports = AgentEnvironmentContributor.shell_exports(context.workspace, opts())
    refute remote_exports =~ "export AIUR_GITHUB_BUDGET_SOCKET="

    local_claude_without_store =
      Command.build_command(context.workspace, nil, nil, false, "rc-name", nil, nil)

    refute local_claude_without_store =~ "export AIUR_GITHUB_BUDGET_SOCKET="

    Application.put_env(:aiur, :lease_database_url, "postgres://shared-store/aiur")
    configured_env = AgentEnvironmentContributor.port_env(context.workspace, opts()) |> Map.new()
    assert Map.fetch!(configured_env, ~c"AIUR_GITHUB_BUDGET_SOCKET") == String.to_charlist(AgentBudgetSocket.socket_path())

    configured_remote_exports = AgentEnvironmentContributor.shell_exports(context.workspace, opts())
    refute configured_remote_exports =~ "export AIUR_GITHUB_BUDGET_SOCKET="

    local_claude_command =
      Command.build_command(context.workspace, nil, nil, false, "rc-name", nil, nil)

    assert local_claude_command =~
             "export AIUR_GITHUB_BUDGET_SOCKET=#{Aiur.Shell.escape(AgentBudgetSocket.socket_path())}"
  end

  test "regression guard: empty registry still scrubs inherited credentials", context do
    Application.put_env(:aiur, :agent_environment_contributors, [])
    previous_secret = System.get_env("GITHUB_APP_NEW_SECRET")
    previous_remote_token = System.get_env("AIUR_TOKEN_NUC")
    System.put_env("GITHUB_APP_NEW_SECRET", "inherited")
    System.put_env("AIUR_TOKEN_NUC", "inherited")

    on_exit(fn ->
      restore_env("GITHUB_APP_NEW_SECRET", previous_secret)
      restore_env("AIUR_TOKEN_NUC", previous_remote_token)
    end)

    port = AgentEnvironment.workspace_env(context.workspace) |> Map.new()
    for name <- @credentials, do: assert(Map.fetch!(port, String.to_charlist(name)) == false)
    assert Map.fetch!(port, ~c"GH_CONFIG_DIR") == false
    shell = shell_env(AgentEnvironment, context)
    for name <- @credentials, do: refute(Map.has_key?(shell, name))
    refute Map.has_key?(shell, "GH_CONFIG_DIR")
  end

  test "process log default and repository state follow the registered contributor", context do
    write_workflow_file!(context.workflow_file, tracker_kind: "github", tracker_repo: "owner/name")
    Application.put_env(:aiur, :env, :dev)
    expected_root = Path.join(context.workflow_root, "repo/owner/name")
    assert AgentProcessLog.default_path() == Path.join(expected_root, "github-quota/agent-processes.tsv")
    assert AgentEnvironment.workspace_env(context.workspace) |> Map.new() |> Map.fetch!(~c"AIUR_REPO_STATE_PATH") |> to_string() == expected_root
    Application.put_env(:aiur, :agent_environment_contributors, [])
    assert AgentProcessLog.default_path() == nil
    neutral_root = Path.join(context.workflow_root, "repo/unknown/unknown")
    assert AgentEnvironment.workspace_env(context.workspace) |> Map.new() |> Map.fetch!(~c"AIUR_REPO_STATE_PATH") |> to_string() == neutral_root
  end

  test "registry skips absent optional callbacks and keeps first non-nil value", context do
    Application.put_env(:aiur, :agent_environment_contributors, [UnsafeContributor, AgentEnvironmentContributor, LaterContributor])
    write_workflow_file!(context.workflow_file, tracker_kind: "github", tracker_repo: "owner/name")
    assert Contributor.repo_slug() == "owner/name"
    assert Contributor.agent_process_log_path() == Path.join(context.workflow_root, "repo/owner/name/github-quota/agent-processes.tsv")
  end

  test "hosted credential census treats missing declarations as unknown" do
    Application.put_env(:aiur, :agent_environment_contributors, [UnsafeContributor, AgentEnvironmentContributor, LaterContributor])

    assert Contributor.hosted_credential_boundaries() == [
             {UnsafeContributor, :unknown},
             {AgentEnvironmentContributor, :agent},
             {LaterContributor, :daemon}
           ]
  end

  def snapshot(module, :port, context) do
    module.workspace_env(context.workspace, opts())
    |> Map.new(fn {name, value} -> {to_string(name), if(value == false, do: false, else: to_string(value))} end)
    |> Map.update!("PATH", fn path ->
      [first | _rest] = String.split(path, ":")
      assert first == AgentGitHubGuard.bin_dir(context.workspace)
      first <> ":<inherited>"
    end)
    |> normalize(context)
  end

  def snapshot(module, :shell, context) do
    module |> shell_env(context) |> Map.drop(~w(HOME PATH PWD SHLVL _)) |> normalize(context)
  end

  defp shell_env(module, context) do
    prefix = module.workspace_env_export_prefix(context.workspace, opts())
    args = ["-i", "HOME=#{context.home}", "PATH=#{System.fetch_env!("PATH")}"] ++ Enum.map(@credentials, &"#{&1}=inherited") ++ ["bash", "-c", prefix <> "\nenv -0"]
    {output, 0} = System.cmd("env", args)

    output
    |> String.split("\0", trim: true)
    |> Map.new(fn row -> row |> String.split("=", parts: 2) |> List.to_tuple() end)
  end

  defp normalize(env, context) do
    replacements = [
      {to_string(:code.priv_dir(:aiur)), "<priv>"},
      {Budget.state_dir(), "<budget>"},
      {context.workspace, "<workspace>"},
      {context.home, "<home>"},
      {context.workflow_root, "<root>"},
      {AgentGitHubGuard.real_gh(), "<gh>"},
      {System.find_executable("git"), "<git>"}
    ]

    Map.new(env, fn
      {name, false} ->
        {name, false}

      {name, value} ->
        normalized = normalize_value(value, replacements)
        normalized = if name == "AIUR_MCP_SOCKET_DIR", do: "<mcp-socket>", else: normalized
        # Main may publish the same build hook into its trusted, content-addressed directory.
        normalized = Regex.replace(~r"<root>/build-gate\.hooks/[a-f0-9]{64}/build_gate\.bash", normalized, "<priv>/build_gate.bash")
        {name, Regex.replace(~r"<root>/build-gate/\.agent-shell-hooks/[a-f0-9]{64}/agent_shell_environment\.bash", normalized, "<priv>/agent_shell_environment.bash")}
    end)
  end

  defp normalize_value(value, replacements) do
    Enum.reduce(replacements, value, fn {path, label}, acc ->
      if is_binary(path), do: String.replace(acc, path, label), else: acc
    end)
  end

  defp opts, do: [label_prefix: "team", github_budget_identity: "aiur-bot"]
  defp fixture(kind), do: @fixture |> File.read!() |> Jason.decode!() |> Map.fetch!(kind)
end
