defmodule Aiur.AgentEnvironment.WorkspaceEnvExportTest do
  import Bitwise
  # Not async: every test here mutates process-global `System.put_env` state
  # (including the ELEVENLABS_API_KEY credential case), which raced concurrent
  # BuildGate readers and made `AIUR_BUILD_START_STAGGER_SECONDS` observe another
  # module's value (#1920).
  use ExUnit.Case, async: false

  alias Aiur.AgentEnvironment
  alias Aiur.GitHub.Budget

  describe "workspace_env_export_prefix/1" do
    test "exports home-relative sidecar paths and scrubs operator credentials" do
      repo_url = "https://github.com/owner/project.git"

      prefix =
        AgentEnvironment.workspace_env_export_prefix("/work/aiur/440",
          base_branch: "integration",
          repo_url: repo_url,
          github_budget_identity: "aiur-bot"
        )

      assert prefix =~ "MISE_TRUSTED_CONFIG_PATHS='/work/aiur/440'"
      assert prefix =~ "AIUR_AGENT_MIX_SCHEDULERS='4'"
      assert prefix =~ "ELIXIR_ERL_OPTIONS='+S 4:4'"
      assert prefix =~ "AIUR_BASE_BRANCH='integration'"
      assert prefix =~ "HEX_HOME='~/.aiur/repo/owner/project/.aiur-hex'"
      assert prefix =~ "HEX_HOME=\"$HOME/${HEX_HOME#\\~/}\""
      assert prefix =~ "AIUR_REPO_STATE_PATH='~/.aiur/repo/owner/project'"
      assert prefix =~ "AIUR_REPO_STATE_PATH=\"$HOME/${AIUR_REPO_STATE_PATH#\\~/}\""
      assert prefix =~ "AIUR_REAL_GH=\n" and prefix =~ "AIUR_REAL_GIT='"
      refute prefix =~ "command -v git"
      assert prefix =~ "AIUR_GITHUB_LABEL_PREFIX='agent'"
      # A remote worker keeps its own budget root, and therefore its own state
      # cache shared with the other agents on that host — the same sharing
      # boundary the budget broker already draws.
      assert prefix =~ ~r{export AIUR_GITHUB_REPO='[\w.-]+/[\w.-]+'\n|unset AIUR_GITHUB_REPO\n}
      assert prefix =~ "AIUR_GITHUB_BUDGET_CONSUMER='workspace:/work/aiur/440'"
      assert prefix =~ "AIUR_GITHUB_BUDGET_ROOT='~/.aiur/github-budget'"
      assert prefix =~ "AIUR_GITHUB_BUDGET_BROKER='/work/aiur/440/.aiur-runtime/bin/aiur-github-budget'"
      assert prefix =~ "AIUR_GITHUB_MAX_INFLIGHT=4"
      assert prefix =~ "AIUR_GITHUB_MAX_INFLIGHT_PER_ENDPOINT=2"
      assert prefix =~ "AIUR_GITHUB_REQUESTS_PER_MINUTE=300"
      assert prefix =~ "AIUR_GITHUB_STAGGER_MS=75"
      assert prefix =~ "export AIUR_REAL_GH\n" and prefix =~ "export AIUR_REAL_GIT\n"
      assert prefix =~ "AIUR_AGENT_BIN='/work/aiur/440/.aiur-runtime/bin'"
      assert prefix =~ "GH_CONFIG_DIR='/work/aiur/440/.aiur-runtime/gh'"
      assert prefix =~ "AIUR_AGENT_QUOTA_STATE_PATH='/work/aiur/440/.aiur-runtime/github-quota'"
      assert prefix =~ "AIUR_AGENT_WORKSPACE='/work/aiur/440'"
      assert prefix =~ "unset AIUR_GITHUB_BUDGET_KEY"
      assert prefix =~ "export AIUR_GITHUB_BUDGET_IDENTITY_KEY='#{Budget.identity_key("machine_user:primary:aiur-bot")}'"
      refute prefix =~ "AIUR_BUILD_GATE_BIN='"
      assert prefix =~ "AIUR_CI_READINESS_TOKEN"
      assert prefix =~ "*_API_KEY"
      refute prefix =~ Aiur.RepoBase.repo_path(repo_url)
      refute prefix =~ "elixir/mise.toml"

      custom_prefix =
        AgentEnvironment.workspace_env_export_prefix("/work/aiur/440",
          base_branch: "integration",
          repo_url: repo_url,
          label_prefix: "team",
          github_budget_identity: "aiur-bot"
        )

      assert custom_prefix =~ "AIUR_GITHUB_LABEL_PREFIX='team'"

      {paths, 0} =
        System.cmd("sh", ["-lc", "#{prefix}; printf '%s|%s|%s|%s' \"$HEX_HOME\" \"$MIX_HOME\" \"$npm_config_cache\" \"$AIUR_REPO_STATE_PATH\""], env: [{"HOME", "/remote-home"}])

      assert paths ==
               "/remote-home/.aiur/repo/owner/project/.aiur-hex|" <>
                 "/remote-home/.aiur/repo/owner/project/.aiur-mix|" <>
                 "/remote-home/.aiur/repo/owner/project/.aiur-npm-cache|" <>
                 "/remote-home/.aiur/repo/owner/project"

      {output, status} =
        System.cmd("bash", ["-c", "false && #{prefix} && printf 'FELL_THROUGH'"],
          env: [{"AIUR_CI_READINESS_TOKEN", "operator-only"}],
          stderr_to_stdout: true
        )

      assert status != 0
      refute output =~ "FELL_THROUGH"

      {output, 0} =
        System.cmd("bash", ["-c", "#{prefix} && printf 'TOKEN=%s' \"${AIUR_CI_READINESS_TOKEN-unset}\""],
          env: [{"AIUR_CI_READINESS_TOKEN", "operator-only"}],
          stderr_to_stdout: true
        )

      assert output == "TOKEN=unset"
    end

    test "returns an empty string for a non-binary path" do
      assert AgentEnvironment.workspace_env_export_prefix(nil) == ""
    end

    test "local export prefixes include build admission while remote prefixes stay gate-free" do
      prefix =
        AgentEnvironment.workspace_env_export_prefix("/work/aiur/440",
          base_branch: "develop",
          build_gate: true
        )

      assert prefix =~ "AIUR_BUILD_GATE_BIN='/work/aiur/440/.aiur-runtime/build-bin'"
      assert prefix =~ "BASH_ENV="
      assert prefix =~ "AIUR_BUILD_GATE_SLOTS='#{Aiur.Config.max_concurrent_builds()}'"
    end
  end

  test "agent port environment carries the MCP socket directory and workspace TMPDIR" do
    workspace = Aiur.TestSupport.tmp_root!("mcp-socket-env")
    File.mkdir_p!(workspace)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace) end)

    env =
      AgentEnvironment.workspace_env(workspace,
        repo_url: "https://github.com/owner/repo.git",
        workspace_root: String.duplicate("w", 140)
      )
      |> Map.new()

    socket_dir = env |> Map.fetch!(~c"AIUR_MCP_SOCKET_DIR") |> to_string()
    tmpdir = env |> Map.fetch!(~c"TMPDIR") |> to_string()
    socket_path = Path.join(socket_dir, "aiur-mcp-9999999-999.sock")
    assert byte_size(socket_path) <= 100, socket_path
    assert Path.basename(tmpdir) == "tmp"
    assert tmpdir == Path.join(workspace, ".aiur-runtime/tmp")
  end

  # Concurrent agents share the host's /tmp, so two of them staging a comment
  # body at the same generic path clobber each other and one publishes the
  # other ticket's workpad (#1763).
  describe "workspace-private TMPDIR" do
    setup do
      workspace = Aiur.TestSupport.tmp_root!("aiur-env-scratch")
      File.mkdir_p!(workspace)
      on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace) end)
      {:ok, workspace: workspace}
    end

    test "workspace_env/1 points TMPDIR at the workspace's own scratch dir", %{workspace: workspace} do
      env = AgentEnvironment.workspace_env(workspace)
      expected = String.to_charlist(Path.join(workspace, ".aiur-runtime/tmp"))
      expected_prefix = String.to_charlist(Path.join(workspace, ".aiur-runtime/tmp/zsh-"))

      assert {~c"TMPDIR", ^expected} = List.keyfind(env, ~c"TMPDIR", 0)
      assert {~c"TMP", ^expected} = List.keyfind(env, ~c"TMP", 0)
      assert {~c"TEMP", ^expected} = List.keyfind(env, ~c"TEMP", 0)
      assert {~c"TMPPREFIX", ^expected_prefix} = List.keyfind(env, ~c"TMPPREFIX", 0)
      refute expected == ~c"/tmp"
      assert File.dir?(Path.join(workspace, ".aiur-runtime/tmp"))
    end

    test "workspace_env/1 unsets inherited TMPDIR when the scratch dir is unusable", %{workspace: workspace} do
      File.mkdir_p!(Path.join(workspace, ".aiur-runtime"))
      File.write!(Path.join(workspace, ".aiur-runtime/tmp"), "not a directory")

      env = AgentEnvironment.workspace_env(workspace)

      assert List.keyfind(env, ~c"TMPDIR", 0) == {~c"TMPDIR", false}
      assert List.keyfind(env, ~c"TMPPREFIX", 0) == {~c"TMPPREFIX", false}
    end

    test "the export prefix redirects TMPDIR for the SSH-launch path", %{workspace: workspace} do
      prefix = AgentEnvironment.workspace_env_export_prefix(workspace, base_branch: "develop")
      runtime_root = Path.join("/tmp", "aiur-xdg-#{System.unique_integer([:positive])}")
      File.mkdir_p!(runtime_root)
      File.chmod!(runtime_root, 0o700)
      on_exit(fn -> Aiur.TestCleanup.rm_rf!(runtime_root) end)

      {resolved, 0} =
        System.cmd("bash", ["-c", "#{prefix} && printf '%s|%s|%s|%s|%s' \"$TMPDIR\" \"$TMP\" \"$TEMP\" \"$TMPPREFIX\" \"$AIUR_MCP_SOCKET_DIR\""],
          env: [{"TMPDIR", "/tmp"}, {"XDG_RUNTIME_DIR", runtime_root}]
        )

      scratch = Path.join(workspace, ".aiur-runtime/tmp")
      [tmpdir, tmp, temp, tmp_prefix, socket_dir] = String.split(resolved, "|")
      assert [tmpdir, tmp, temp, tmp_prefix] == [scratch, scratch, scratch, "#{scratch}/zsh-"]
      assert socket_dir =~ ~r|/aiur-xdg-\d+/aiur-\d+/[0-9a-f]{10}$|
      assert File.dir?(socket_dir)
      assert (File.stat!(socket_dir).mode &&& 0o777) == 0o700
      assert File.dir?(scratch)
    end

    # A path whose parent component is a regular file always fails with ENOTDIR,
    # for root as well as an ordinary user — unlike chmod bits, which root
    # ignores, or `/proc`, which only exists on Linux.
    test "the export prefix keeps launching when the scratch dir cannot be created", %{workspace: workspace} do
      File.write!(Path.join(workspace, "blocker"), "regular file")
      unwritable = Path.join(workspace, "blocker/nested")

      prefix = AgentEnvironment.workspace_env_export_prefix(unwritable, base_branch: "develop")

      {resolved, 0} =
        System.cmd("bash", ["-c", "#{prefix} && printf '%s' \"$TMPDIR\""],
          env: [{"TMPDIR", "/tmp"}],
          stderr_to_stdout: true
        )

      assert resolved == "/tmp"
    end
  end
end
