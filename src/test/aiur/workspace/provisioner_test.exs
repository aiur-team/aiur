defmodule Aiur.Workspace.ProvisionerTest do
  use Aiur.TestSupport

  alias Aiur.{AgentGitHubGuard, Workflow, Workspace}
  alias Aiur.Workspace.Provisioner

  @linux_build_gate match?({:unix, :linux}, :os.type()) and
                      not is_nil(System.find_executable("flock"))
  @linux_only if(@linux_build_gate,
                do: [linux_lock: true],
                else: [skip: "requires Linux flock leases"]
              )

  test "remote workers receive the bundled agent skill install script" do
    parent = self()

    runner = fn host, script, timeout ->
      send(parent, {:remote_install, host, script, timeout})
      {:ok, {"", 0}}
    end

    assert :ok = Provisioner.maybe_install_agent_support("/remote/workspace", "worker-1", runner)
    assert_received {:remote_install, "worker-1", script, timeout}
    assert is_integer(timeout) and timeout > 0
    assert script =~ ".claude/skills/design-import"
    assert script =~ "agents/openai.yaml"
    assert script =~ ".codex/skills/design-import"
    assert script =~ AgentGitHubGuard.remote_install_script("/remote/workspace", remote_host: "worker-1")
    # Without a workspace-private scratch dir, remote agents fall back to the
    # worker's shared /tmp and clobber each other's staged files (#1763).
    assert script =~ ".aiur-runtime/tmp"
  end

  test "local workspaces get command guards and a private scratch directory" do
    workspace = Aiur.TestSupport.tmp_root!("aiur-provision-scratch")
    File.mkdir_p!(workspace)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace) end)

    assert :ok = Provisioner.maybe_install_agent_support(workspace, nil)
    assert File.dir?(Path.join(workspace, ".aiur-runtime/tmp"))

    elixir_wrapper = Path.join(workspace, ".aiur-runtime/build-bin/elixir")
    mix_wrapper = Path.join(workspace, ".aiur-runtime/build-bin/mix")
    mise_wrapper = Path.join(workspace, ".aiur-runtime/build-bin/mise")
    assert File.regular?(elixir_wrapper)
    assert File.regular?(mix_wrapper)
    assert File.regular?(mise_wrapper)

    mix_inode = File.stat!(mix_wrapper).inode
    assert :ok = Provisioner.maybe_install_agent_support(workspace, nil)
    assert File.stat!(mix_wrapper).inode == mix_inode
  end

  @tag @linux_only
  test "bulk workspace creation caps external POSIX after_create child builds" do
    test_root = Aiur.TestSupport.tmp_root!("workspace-build-gate")
    workspace_root = Path.join(test_root, "workspaces")
    bin_dir = Path.join(test_root, "bin")
    active_path = Path.join(test_root, "active")
    max_path = Path.join(test_root, "max")
    previous_build_gate_dir = Application.get_env(:aiur, :build_gate_dir_override)
    previous_lease_path = System.get_env("AIUR_BUILD_GATE_LEASE_PATH")
    previous_lease_token = System.get_env("AIUR_BUILD_GATE_LEASE_TOKEN")
    Application.put_env(:aiur, :build_gate_dir_override, Path.join(test_root, "build-gate"))
    assert Aiur.BuildGate.gate_dir() == Path.join(test_root, "build-gate")
    System.delete_env("AIUR_BUILD_GATE_LEASE_PATH")
    System.delete_env("AIUR_BUILD_GATE_LEASE_TOKEN")
    # `File.rm_rf/1`, not the bang: this test deliberately leaves external child
    # builds running under `test_root`, and one still writing when teardown
    # walks the tree makes `rm_rf!` raise `:eexist` and fail the test on its
    # cleanup rather than on its subject — likelier the busier the box (#2548).
    on_exit(fn ->
      case previous_build_gate_dir do
        nil -> Application.delete_env(:aiur, :build_gate_dir_override)
        path -> Application.put_env(:aiur, :build_gate_dir_override, path)
      end

      restore_env("AIUR_BUILD_GATE_LEASE_PATH", previous_lease_path)
      restore_env("AIUR_BUILD_GATE_LEASE_TOKEN", previous_lease_token)

      Aiur.TestCleanup.rm_rf!(test_root)
    end)

    File.mkdir_p!(bin_dir)
    File.write!(active_path, "0\n")
    File.write!(max_path, "0\n")
    write_concurrency_probe!(Path.join(bin_dir, "mise"), active_path, max_path)

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "memory",
      workspace_root: workspace_root,
      max_concurrent_builds: 1,
      build_start_stagger_seconds: 0,
      min_free_memory_mb: nil,
      hook_after_create: """
      git -C "$PWD" init --quiet -b main
      git -C "$PWD" config user.email test@example.com
      git -C "$PWD" config user.name "Test User"
      printf initialized > README.md
      git -C "$PWD" add README.md
      git -C "$PWD" commit --quiet -m init
      printf '#!/bin/sh\nexec mise exec -- mix compile\n' > hook-build
      chmod +x hook-build
      probe_bin=#{Aiur.Shell.escape(bin_dir)}
      if [ -n "${AIUR_BUILD_GATE_BIN:-}" ]; then
        case "$PATH" in "$AIUR_BUILD_GATE_BIN":*) ;; *) exit 88 ;; esac
      fi
      PATH="${AIUR_BUILD_GATE_BIN:+$AIUR_BUILD_GATE_BIN:}$probe_bin:/usr/bin:/bin" ./hook-build
      """
    )

    1..4
    |> Task.async_stream(
      fn identifier -> Workspace.create_for_issue("BUILD-#{identifier}") end,
      max_concurrency: 4,
      ordered: false,
      timeout: 15_000
    )
    |> Enum.each(fn result -> assert match?({:ok, {:ok, _workspace}}, result) end)

    assert File.read!(max_path) == "1\n"
  end

  test "remote support installation failures stop workspace preparation" do
    runner = fn _host, _script, _timeout -> {:ok, {"unsafe support path", 73}} end

    assert {:error, {:remote_agent_support_install_failed, {:ok, {"unsafe support path", 73}}}} =
             Provisioner.maybe_install_agent_support("/remote/workspace", "worker-1", runner)
  end

  test "remote refresh repair installs only the portable GitHub guard" do
    root = Aiur.TestSupport.tmp_root!("remote-guard-repair")
    workspace = Path.join(root, "workspace")
    home = Path.join(root, "home")
    File.mkdir_p!(workspace)
    File.mkdir_p!(home)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    runner = fn "worker-1", script, timeout ->
      assert is_integer(timeout) and timeout > 0

      {output, status} =
        System.cmd("sh", ["-c", script],
          env: [{"HOME", home}, {"XDG_CONFIG_HOME", Path.join(home, ".config")}, {"GH_CONFIG_DIR", Path.join(home, ".config/gh")}],
          stderr_to_stdout: true
        )

      {:ok, {output, status}}
    end

    assert :ok = Provisioner.repair_agent_github_guard(workspace, "worker-1", runner)

    for command <- ~w(gh git aiur-github-budget) do
      path = Path.join([workspace, ".aiur-runtime", "bin", command])
      assert File.regular?(path)
      assert Bitwise.band(File.stat!(path).mode, 0o111) == 0o111
    end

    assert File.dir?(Path.join(workspace, ".aiur-runtime/gh"))
    refute File.exists?(Path.join(workspace, ".claude/skills"))
    refute File.exists?(Path.join(workspace, ".codex/skills"))
  end

  test "remote refresh repair propagates installer failure" do
    root = Aiur.TestSupport.tmp_root!("remote-guard-unsafe")
    workspace = Path.join(root, "workspace")
    home = Path.join(root, "home")
    outside = Path.join(root, "outside-config")
    File.mkdir_p!(Path.join(workspace, ".aiur-runtime"))
    File.mkdir_p!(home)
    File.mkdir_p!(outside)
    File.write!(Path.join(outside, "sentinel"), "unchanged")
    File.ln_s!(outside, Path.join(workspace, ".aiur-runtime/gh"))
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    runner = fn _host, script, _timeout ->
      {output, status} =
        System.cmd("sh", ["-c", script],
          env: [{"HOME", home}, {"XDG_CONFIG_HOME", Path.join(home, ".config")}, {"GH_CONFIG_DIR", Path.join(home, ".config/gh")}],
          stderr_to_stdout: true
        )

      {:ok, {output, status}}
    end

    assert {:error, {:remote_agent_github_guard_repair_failed, {:ok, {"unsafe agent gh config dir\n", 73}}}} =
             Provisioner.repair_agent_github_guard(workspace, "worker-1", runner)

    assert File.read!(Path.join(outside, "sentinel")) == "unchanged"
    assert File.ls!(outside) == ["sentinel"]
  end

  defp write_concurrency_probe!(path, active_path, max_path) do
    active_path = Aiur.Shell.escape(active_path)
    max_path = Aiur.Shell.escape(max_path)

    File.write!(path, """
    #!/usr/bin/env bash
    exec 9>>#{active_path}.lock
    flock 9
    active=$(<#{active_path})
    active=$((active + 1))
    printf '%s\n' "$active" > #{active_path}
    max=$(<#{max_path})
    if ((active > max)); then printf '%s\n' "$active" > #{max_path}; fi
    flock -u 9
    sleep 0.3
    flock 9
    active=$(<#{active_path})
    printf '%s\n' "$((active - 1))" > #{active_path}
    flock -u 9
    """)

    File.chmod!(path, 0o755)
  end

  test "parse_remote_workspace_output/1 with valid marker line returns ok tuple" do
    noise = "some\npreamble\n"
    marker_line = "__AIUR_WORKSPACE__\t1\t/resolved/path\n"
    output = noise <> marker_line <> "more noise\n"

    assert {:ok, "/resolved/path", true} = Provisioner.parse_remote_workspace_output(output)
  end

  test "parse_remote_workspace_output/1 with created=0 returns created? false" do
    output = "noise\n__AIUR_WORKSPACE__\t0\t/some/path\nmore\n"

    assert {:ok, "/some/path", false} = Provisioner.parse_remote_workspace_output(output)
  end

  test "parse_remote_workspace_output/1 with malformed output returns error" do
    bad = "no marker here at all\nfoo\nbar\n"

    assert {:error, {:workspace_prepare_failed, :invalid_output, _}} =
             Provisioner.parse_remote_workspace_output(bad)
  end

  test "parse_remote_workspace_output/1 with wrong field count returns error" do
    # Only 2 fields instead of 3
    bad = "__AIUR_WORKSPACE__\t1\n"

    assert {:error, {:workspace_prepare_failed, :invalid_output, _}} =
             Provisioner.parse_remote_workspace_output(bad)
  end

  test "ensure_workspace/2 on a valid existing checkout returns false and preserves contents" do
    tmp = Aiur.TestSupport.tmp_root!("prov")
    init_repo!(tmp)
    sentinel = Path.join(tmp, "sentinel.txt")
    File.write!(sentinel, "wip")

    on_exit(fn -> Aiur.TestCleanup.rm_rf!(tmp) end)

    assert {:ok, ^tmp, false} = Provisioner.ensure_workspace(tmp, nil)
    assert File.read!(sentinel) == "wip"
  end

  test "reports interrupted Git initialization as existing but refuses it for use" do
    workspace = Aiur.TestSupport.tmp_root!("prov_unborn")
    File.mkdir_p!(workspace)
    {_output, 0} = System.cmd("git", ["init", "--quiet", workspace], stderr_to_stdout: true)
    notes = Path.join(workspace, "notes.txt")
    File.write!(notes, "do not discard\n")

    on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace) end)

    assert {:ok, ^workspace, false} = Provisioner.ensure_workspace(workspace, nil)

    assert {:error, {:workspace_ambiguous, ^workspace, :invalid_git_checkout}} =
             Provisioner.ensure_workspace_usable(workspace, nil, false)

    assert File.read!(notes) == "do not discard\n"
  end

  test "quarantines unproven non-Git contents without deleting them" do
    workspace = Aiur.TestSupport.tmp_root!("prov_unproven")
    notes = Path.join(workspace, "notes.txt")
    File.mkdir_p!(workspace)
    File.write!(notes, "agent WIP\n")

    on_exit(fn ->
      Aiur.TestCleanup.rm_rf!(workspace)
      Enum.each(Path.wildcard(workspace <> ".stale-*"), &Aiur.TestCleanup.rm_rf!/1)
    end)

    assert {:ok, ^workspace, true} = Provisioner.ensure_workspace(workspace, nil)

    assert [stale] = Path.wildcard(workspace <> ".stale-*")
    assert File.read!(Path.join(stale, "notes.txt")) == "agent WIP\n"
  end

  test "completion proof makes an intentionally non-Git workspace reusable" do
    workspace = Aiur.TestSupport.tmp_root!("prov_ready")
    notes = Path.join(workspace, "notes.txt")
    File.mkdir_p!(workspace)
    File.write!(notes, "intentional non-git workspace\n")

    on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace) end)

    assert :ok = Provisioner.mark_workspace_ready(workspace, nil)
    assert {:ok, ^workspace, false} = Provisioner.ensure_workspace(workspace, nil)
    refute Provisioner.bootstrap_required?(workspace, nil, false)
    assert File.read!(notes) == "intentional non-git workspace\n"
  end

  test "partial agent-skill installation is not a non-Git completion proof" do
    workspace = Aiur.TestSupport.tmp_root!("prov_partial_skills")
    skill = Path.join([workspace, ".claude", "skills", "aiur-agent", "SKILL.md"])
    notes = Path.join(workspace, "notes.txt")
    File.mkdir_p!(Path.dirname(skill))
    File.write!(skill, "partial bootstrap\\n")
    File.write!(notes, "preserve this work\\n")

    on_exit(fn ->
      Aiur.TestCleanup.rm_rf!(workspace)
      Enum.each(Path.wildcard(workspace <> ".stale-*"), &Aiur.TestCleanup.rm_rf!/1)
    end)

    assert {:ok, ^workspace, true} = Provisioner.ensure_workspace(workspace, nil)

    assert [stale] = Path.wildcard(workspace <> ".stale-*")
    assert File.read!(Path.join(stale, ".claude/skills/aiur-agent/SKILL.md")) == "partial bootstrap\\n"
    assert File.read!(Path.join(stale, "notes.txt")) == "preserve this work\\n"
  end

  test "refuses an after_create hook that leaves a logs-only workspace non-Git, then self-heals on retry" do
    test_root = Aiur.TestSupport.tmp_root!("prov_completion")
    workspace_root = Path.join(test_root, "workspaces")

    on_exit(fn -> Aiur.TestCleanup.rm_rf!(test_root) end)

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "memory",
      workspace_root: workspace_root,
      hook_after_create: "printf initialized > README.md"
    )

    workspace = Workspace.workspace_path_under(workspace_root, "PROOF-1")
    log_path = Path.join([workspace, "logs", "agent.ndjson"])
    File.mkdir_p!(Path.dirname(log_path))
    File.write!(log_path, "{\"event\":\"startup\"}\n")

    assert {:error, {:workspace_ambiguous, ^workspace, :unproven_contents}} =
             Workspace.create_for_issue("PROOF-1")

    # #1317: a hook that exits 0 without producing a real checkout must not
    # leave a permanently stuck workspace behind for the next dispatch to
    # inherit — the failed attempt is torn down so a later provision can
    # start clean instead of hitting the same ambiguity forever.
    refute File.exists?(workspace)

    write_workflow_file!(Workflow.workflow_file_path(),
      tracker_kind: "memory",
      workspace_root: workspace_root,
      hook_after_create: """
      git -C "$PWD" init --quiet -b main .
      git -C "$PWD" config user.email test@example.com
      git -C "$PWD" config user.name "Test User"
      printf initialized > README.md
      git -C "$PWD" add README.md
      git -C "$PWD" commit --quiet -m init
      """
    )

    assert {:ok, ^workspace} = Workspace.create_for_issue("PROOF-1")
    assert File.exists?(Path.join(workspace, ".git"))
  end

  test "ensure_workspace/5 marks a logs-only directory for initial provisioning" do
    workspace = Aiur.TestSupport.tmp_root!("prov_logs_only")
    log_path = Path.join([workspace, "logs", "agent.md"])
    File.mkdir_p!(Path.dirname(log_path))
    File.write!(log_path, "preserve this transcript\n")

    on_exit(fn -> Aiur.TestCleanup.rm_rf!(workspace) end)

    assert {:ok, ^workspace, true} =
             Provisioner.ensure_workspace(workspace, nil, nil, "aiur/123-workspace-recovery", nil)

    assert File.read!(log_path) == "preserve this transcript\n"
  end

  test "remote setup refuses a logs-only workspace before a provider can receive its cwd" do
    test_root = Aiur.TestSupport.tmp_root!("prov_remote_logs")
    workspace = Path.join(test_root, "workspace")
    log_path = Path.join([workspace, "logs", "agent.md"])
    fake_ssh = Path.join(test_root, "ssh")
    previous_path = System.get_env("PATH")

    on_exit(fn ->
      restore_env("PATH", previous_path)
      Aiur.TestCleanup.rm_rf!(test_root)
    end)

    File.mkdir_p!(Path.dirname(log_path))
    File.write!(log_path, "preserve this transcript\n")
    # Stands in for a real `ssh`: run the last argument (the remote command)
    # with the startup variables the launcher sends through `-o SetEnv=`, so the
    # stub keeps working when the option list in front of the destination grows.
    File.write!(
      fake_ssh,
      """
      #!/bin/sh
      while [ "$#" -gt 1 ]; do shift; done
      BASH_ENV=/dev/null ENV=/dev/null HOME=/dev/null ZDOTDIR=/dev/null exec sh -c "$1"
      """
    )

    File.chmod!(fake_ssh, 0o755)
    System.put_env("PATH", test_root <> ":" <> (previous_path || ""))

    assert {:error, {:workspace_prepare_failed, "worker-1", 65, _output}} =
             Provisioner.ensure_workspace(workspace, "worker-1")

    assert File.read!(log_path) == "preserve this transcript\n"
  end

  test "quarantines a logs-only workspace whose logs node is not a safe directory" do
    workspace = Aiur.TestSupport.tmp_root!("prov_invalid_logs")
    File.mkdir_p!(workspace)
    File.write!(Path.join(workspace, "logs"), "not a directory")

    on_exit(fn ->
      Aiur.TestCleanup.rm_rf!(workspace)
      Enum.each(Path.wildcard(workspace <> ".stale-*"), &Aiur.TestCleanup.rm_rf!/1)
    end)

    assert {:ok, ^workspace, true} = Provisioner.ensure_workspace(workspace, nil, nil, "aiur/invalid-logs", nil)
    assert [stale] = Path.wildcard(workspace <> ".stale-*")
    assert File.read!(Path.join(stale, "logs")) == "not a directory"
  end

  test "ensure_workspace/2 on a stale plain file replaces it and returns created? true" do
    test_root = Aiur.TestSupport.tmp_root!("prov_stale")
    workspace_root = Path.join(test_root, "workspaces")
    File.mkdir_p!(workspace_root)

    on_exit(fn -> Aiur.TestCleanup.rm_rf!(test_root) end)

    write_workflow_file!(Workflow.workflow_file_path(), workspace_root: workspace_root)

    # Put a plain file where a workspace directory is expected
    workspace = Path.join(workspace_root, "stale-file-ws")
    File.write!(workspace, "stale data")

    assert {:ok, ^workspace, true} = Provisioner.ensure_workspace(workspace, nil)
    assert File.dir?(workspace)
  end

  test "resolve_branch_name/3 resumes the checked-out branch after a title edit" do
    root = Aiur.TestSupport.tmp_root!("provisioner-branch")
    workspace = Path.join(root, "123")
    File.mkdir_p!(root)
    init_repo!(workspace)
    git!(["-C", workspace, "checkout", "--quiet", "-b", "aiur/123-fix-login"])

    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    context = ticket_context("aiur/123-fix-login-and-signup")

    assert Provisioner.resolve_branch_name(workspace, context, fn _ticket_id ->
             flunk("a checked-out ticket branch must win over a fresh title slug")
           end) == "aiur/123-fix-login"
  end

  test "resolve_branch_name/3 resumes an open PR head after a deleted workspace" do
    workspace = Aiur.TestSupport.tmp_root!("missing")
    context = ticket_context("aiur/123-fix-login-and-signup")

    assert Provisioner.resolve_branch_name(workspace, context, fn ticket_id ->
             assert ticket_id == "123"
             {:ok, %{"head" => %{"ref" => "aiur/123-fix-login"}}}
           end) == "aiur/123-fix-login"
  end

  defp ticket_context(branch_name) do
    %{
      issue_id: "issue-123",
      issue_identifier: "123",
      issue_state: "rework",
      issue_labels: ["agent:rework"],
      pr_head_ref: nil,
      branch_name: branch_name
    }
  end

  defp init_repo!(repo) do
    File.mkdir_p!(repo)
    git!(["init", "--quiet", "-b", "main", repo])
    git!(["-C", repo, "config", "user.email", "t@example.com"])
    git!(["-C", repo, "config", "user.name", "T"])
    File.write!(Path.join(repo, "README.md"), "initial\n")
    git!(["-C", repo, "add", "."])
    git!(["-C", repo, "commit", "--quiet", "-m", "initial"])
  end

  defp git!(args) do
    {out, 0} = Aiur.TestGit.cmd(args)
    out
  end
end
