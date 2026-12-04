defmodule Aiur.Workspace.AttributionHooksSetupTest do
  use ExUnit.Case, async: true

  alias Aiur.Workspace.AttributionGuard

  @hooks_path Path.expand("../../../../.aiur/hooks", __DIR__)
  @installer_path Path.expand("../../../../scripts/install-attribution-hooks", __DIR__)

  test "after_create installs hooks that strip AI trailers and preserve human co-authors" do
    root = Aiur.TestSupport.tmp_root!("attribution-hooks-setup")
    workspace = Path.join(root, "workspace")
    origin = Path.join(root, "origin.git")
    seed = Path.join(root, "seed")
    File.mkdir_p!(workspace)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)

    File.mkdir_p!(origin)
    git!(origin, ["init", "--bare", "--quiet", "--initial-branch=main"])
    git!(root, ["clone", "--quiet", origin, seed])
    git!(seed, ["config", "user.name", "Test User"])
    git!(seed, ["config", "user.email", "test@example.com"])
    File.mkdir_p!(Path.join(seed, "scripts"))
    File.cp!(@installer_path, Path.join(seed, "scripts/install-attribution-hooks"))
    File.chmod!(Path.join(seed, "scripts/install-attribution-hooks"), 0o755)
    File.write!(Path.join(seed, "README.md"), "base\n")
    git!(seed, ["add", "README.md", "scripts/install-attribution-hooks"])
    git!(seed, ["commit", "--quiet", "-m", "base"])
    git!(seed, ["push", "--quiet", "origin", "main"])

    {:ok, hooks} = YamlElixir.read_from_file(@hooks_path)

    {output, 0} =
      System.cmd("sh", ["-c", hooks["after_create"]],
        cd: workspace,
        stderr_to_stdout: true,
        env: [
          {"PATH", "#{Path.dirname(System.get_env("AIUR_REAL_GIT") || System.find_executable("git"))}:/bin"},
          {"THIS_REPOSITORY_URL", origin},
          {"THIS_BASE_BRANCH", "main"},
          {"AIUR_TICKET_BRANCH", "aiur/test"},
          {"AIUR_GIT_NAME", "Test User"},
          {"AIUR_GIT_EMAIL", "test@example.com"},
          {"AIUR_REPO_STATE_PATH", Path.join(root, "state")}
        ]
      )

    assert output =~ "Cloning into"
    assert File.regular?(Path.join(workspace, ".git/hooks/commit-msg"))
    assert File.regular?(Path.join(workspace, ".git/hooks/pre-push"))

    git!(workspace, ["config", "user.name", "Test User"])
    git!(workspace, ["config", "user.email", "test@example.com"])
    File.write!(Path.join(workspace, "change"), "content\n")
    git!(workspace, ["add", "change"])

    git!(workspace, [
      "commit",
      "-m",
      "change\n\nCo-authored-by: Claude <noreply@anthropic.com>\nCo-authored-by: Human <human@example.com>\nGenerated with Claude Code\nhttps://claude.ai/code/session_abc"
    ])

    message = git!(workspace, ["show", "-s", "--format=%B", "HEAD"])
    refute message =~ "Claude"
    refute message =~ "Generated with"
    refute message =~ "claude.ai"
    assert message =~ "Co-authored-by: Human <human@example.com>"
  end

  test "installer chains existing hooks and preserves their input" do
    root = Aiur.TestSupport.tmp_root!("attribution-hooks-chain")
    workspace = Path.join(root, "workspace")
    File.mkdir_p!(workspace)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    git!(workspace, ["init", "--quiet", "-b", "main"])
    git!(workspace, ["config", "user.name", "Test User"])
    git!(workspace, ["config", "user.email", "test@example.com"])
    File.write!(Path.join(workspace, "initial"), "initial\n")
    git!(workspace, ["add", "initial"])
    git!(workspace, ["commit", "--quiet", "-m", "initial"])

    commit_hook = Path.join(workspace, ".git/hooks/commit-msg")
    pre_push_hook = Path.join(workspace, ".git/hooks/pre-push")
    File.write!(commit_hook, "#!/bin/sh\necho called > commit-hook-called\n")
    File.write!(pre_push_hook, "#!/bin/sh\ncat > pre-push-input\n")
    File.chmod!(commit_hook, 0o755)
    File.chmod!(pre_push_hook, 0o755)

    {output, 0} = System.cmd(@installer_path, [workspace], stderr_to_stdout: true)
    assert output == ""
    assert File.read!(commit_hook <> ".aiur-original") =~ "commit-hook-called"
    assert File.read!(pre_push_hook <> ".aiur-original") =~ "pre-push-input"

    message_path = Path.join(workspace, "message")
    File.write!(message_path, "subject\n\nCo-authored-by: Claude <noreply@anthropic.com>\nCo-authored-by: Human <human@example.com>\n")
    {output, 0} = System.cmd(commit_hook, [message_path], cd: workspace, stderr_to_stdout: true)
    assert output == ""
    refute File.read!(message_path) =~ "Claude"
    assert File.read!(message_path) =~ "Human <human@example.com>"
    assert File.exists?(Path.join(workspace, "commit-hook-called"))

    File.write!(Path.join(workspace, "safe"), "safe\n")
    git!(workspace, ["add", "safe"])
    git!(workspace, ["commit", "--quiet", "-m", "safe commit"])
    sha = String.trim(git!(workspace, ["rev-parse", "HEAD"]))
    push_input = "refs/heads/main #{sha} refs/heads/main 0000000000000000000000000000000000000000\n"
    {output, 0} = System.cmd("sh", ["-c", "cd \"$1\" && printf '%s' \"$2\" | .git/hooks/pre-push", "sh", workspace, push_input], stderr_to_stdout: true)
    assert output == ""
    assert File.read!(Path.join(workspace, "pre-push-input")) == push_input
  end

  test "remote support script installs commit stripping and push refusal" do
    root = Aiur.TestSupport.tmp_root!("remote-attribution-hooks")
    workspace = Path.join(root, "workspace")
    File.mkdir_p!(workspace)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    git!(workspace, ["init", "--quiet", "-b", "main"])
    git!(workspace, ["config", "user.name", "Test User"])
    git!(workspace, ["config", "user.email", "test@example.com"])
    File.write!(Path.join(workspace, "base"), "base\n")
    git!(workspace, ["add", "base"])
    git!(workspace, ["commit", "--quiet", "-m", "base"])

    script = AttributionGuard.remote_install_script(workspace)
    assert {_output, 0} = System.cmd("sh", ["-c", script], stderr_to_stdout: true)
    hook = Path.join(workspace, ".git/hooks/commit-msg")
    pre_push = Path.join(workspace, ".git/hooks/pre-push")
    assert File.regular?(hook)
    assert File.regular?(pre_push)

    message = Path.join(root, "message")
    File.write!(message, "checkpoint\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n")
    assert {_output, 0} = System.cmd(hook, [message], stderr_to_stdout: true)
    refute File.read!(message) =~ "Claude"

    File.write!(message, "checkpoint bypass\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n")
    git!(workspace, ["-c", "core.hooksPath=/dev/null", "commit", "--allow-empty", "-F", message])
    sha = String.trim(git!(workspace, ["rev-parse", "HEAD"]))
    push_input = "refs/heads/feature #{sha} refs/heads/feature 0000000000000000000000000000000000000000\n"

    {output, status} =
      System.cmd("sh", ["-c", "cd \"$1\" && printf '%s' \"$2\" | .git/hooks/pre-push", "sh", workspace, push_input], stderr_to_stdout: true)

    assert status == 1, output
    assert output =~ "AI attribution remains"
  end

  test "remote support script refuses git metadata outside the workspace" do
    root = Aiur.TestSupport.tmp_root!("remote-attribution-hooks-outside-gitdir")
    workspace = Path.join(root, "workspace")
    external = Path.join(root, "external")
    File.mkdir_p!(workspace)
    File.mkdir_p!(external)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    git!(external, ["init", "--quiet", "-b", "main"])
    git!(external, ["config", "user.name", "Test User"])
    git!(external, ["config", "user.email", "test@example.com"])
    File.write!(Path.join(external, "tracked"), "external\n")
    git!(external, ["add", "tracked"])
    git!(external, ["commit", "--quiet", "-m", "external base"])
    File.write!(Path.join(workspace, ".git"), "gitdir: #{Path.join(external, ".git")}\n")

    script = AttributionGuard.remote_install_script(workspace)
    {output, status} = System.cmd("sh", ["-c", script], stderr_to_stdout: true)

    assert status == 31, output
    assert output =~ "git metadata outside workspace"
    refute File.exists?(Path.join(external, ".git/hooks/commit-msg"))
    refute File.exists?(Path.join(external, ".git/hooks/pre-push"))
  end

  test "remote support script refuses a hooks symlink outside the workspace" do
    root = Aiur.TestSupport.tmp_root!("remote-attribution-hooks-outside-hooks")
    workspace = Path.join(root, "workspace")
    external = Path.join(root, "external-hooks")
    File.mkdir_p!(workspace)
    File.mkdir_p!(external)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    git!(workspace, ["init", "--quiet", "-b", "main"])
    Aiur.TestCleanup.rm_rf!(Path.join(workspace, ".git/hooks"))
    File.ln_s!(external, Path.join(workspace, ".git/hooks"))

    script = AttributionGuard.remote_install_script(workspace)
    {output, status} = System.cmd("sh", ["-c", script], stderr_to_stdout: true)

    assert status == 31, output
    assert output =~ "hook directory is a symlink"
    refute File.exists?(Path.join(external, "commit-msg"))
    refute File.exists?(Path.join(external, "pre-push"))
  end

  for {hook_name, marker} <- [{"commit-msg", "aiur-attribution-guard"}, {"pre-push", "aiur-attribution-pre-push"}] do
    test "remote support script refuses a symlinked #{hook_name} hook" do
      root = Aiur.TestSupport.tmp_root!("remote-attribution-symlinked-#{unquote(hook_name)}")
      workspace = Path.join(root, "workspace")
      external_hook = Path.join(root, "external-hook")
      File.mkdir_p!(workspace)
      on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
      git!(workspace, ["init", "--quiet", "-b", "main"])
      git_hooks = Path.join(workspace, ".git/hooks")
      File.write!(external_hook, "#!/bin/sh\n# #{unquote(marker)}\n")
      File.ln_s!(external_hook, Path.join(git_hooks, unquote(hook_name)))

      script = AttributionGuard.remote_install_script(workspace)
      {output, status} = System.cmd("sh", ["-c", script], stderr_to_stdout: true)

      assert status == 31, output
      assert output =~ "refusing symlinked hook"
      assert File.read!(external_hook) == "#!/bin/sh\n# #{unquote(marker)}\n"
    end
  end

  test "remote support replaces a hard-linked managed hook without changing its other link" do
    root = Aiur.TestSupport.tmp_root!("remote-attribution-hardlinked-hook")
    workspace = Path.join(root, "workspace")
    external_hook = Path.join(root, "external-hook")
    File.mkdir_p!(Path.join(workspace, ".git/hooks"))
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    git!(workspace, ["init", "--quiet"])

    File.write!(external_hook, "#!/bin/sh\n# aiur-attribution-guard\nold\n")
    File.ln!(external_hook, Path.join(workspace, ".git/hooks/commit-msg"))

    script = AttributionGuard.remote_install_script(workspace)
    {output, status} = System.cmd("sh", ["-c", script], stderr_to_stdout: true)

    assert status == 0, output
    assert File.read!(external_hook) == "#!/bin/sh\n# aiur-attribution-guard\nold\n"
    installed_hook = Path.join(workspace, ".git/hooks/commit-msg")
    assert File.read!(installed_hook) =~ "strip generated AI attribution"
    refute File.stat!(installed_hook).inode == File.stat!(external_hook).inode
  end

  # #4623: the pre-push guard scans only the commits a push introduces, never history inherited from main.
  @ai_message "subject\n\nCo-authored-by: Claude <noreply@anthropic.com>"

  for {installer, install} <- [script: :script, guard: :guard] do
    test "#{installer}: a new branch with an inherited AI-trailer commit and a clean new commit pushes" do
      workspace = pushed_main_workspace!(unquote(install), "inherited")
      git!(workspace, ["checkout", "--quiet", "-b", "feature"])
      commit!(workspace, "clean new commit")

      assert {_output, 0} = push(workspace, "feature")
      assert git!(workspace, ["ls-remote", "origin", "refs/heads/feature"]) =~ "refs/heads/feature"
    end

    test "#{installer}: a new branch with a new AI-trailer commit is refused and names it" do
      workspace = pushed_main_workspace!(unquote(install), "new-branch")
      git!(workspace, ["checkout", "--quiet", "-b", "clean"])
      commit!(workspace, "clean sibling commit")
      assert {_output, 0} = push(workspace, "clean")
      git!(workspace, ["checkout", "--quiet", "-b", "feature", "main"])
      sha = commit!(workspace, "bad new commit\n\nCo-authored-by: Claude <noreply@anthropic.com>")

      assert {output, status} = push(workspace, "feature")
      assert status != 0, output
      assert output =~ "refusing to push commit #{sha} (bad new commit)"
      refute output =~ "(subject)"
    end

    test "#{installer}: an existing branch pushed with a new AI-trailer commit is refused" do
      workspace = pushed_main_workspace!(unquote(install), "existing-branch")
      git!(workspace, ["checkout", "--quiet", "-b", "feature"])
      commit!(workspace, "clean new commit")
      assert {_output, 0} = push(workspace, "feature")
      sha = commit!(workspace, "bad update\n\nCo-authored-by: Claude <noreply@anthropic.com>")

      assert {output, status} = push(workspace, "feature")
      assert status != 0, output
      assert output =~ "refusing to push commit #{sha} (bad update)"
    end

    test "#{installer}: an existing branch pushed after merging a base with an AI-trailer commit pushes" do
      workspace = pushed_main_workspace!(unquote(install), "base-merge")
      git!(workspace, ["checkout", "--quiet", "-b", "feature"])
      commit!(workspace, "clean new commit")
      assert {_output, 0} = push(workspace, "feature")
      git!(workspace, ["checkout", "--quiet", "main"])
      commit!(workspace, "landed on main\n\nCo-authored-by: Claude <noreply@anthropic.com>")
      git!(workspace, ["push", "--quiet", "--no-verify", "origin", "main"])
      git!(workspace, ["checkout", "--quiet", "feature"])
      git!(workspace, ["merge", "--quiet", "--no-ff", "--no-edit", "main"])

      assert {_output, 0} = push(workspace, "feature")
    end
  end

  # A clone whose pushed main already carries an AI-trailer commit, as old squash merges do.
  defp pushed_main_workspace!(install, name) do
    root = Aiur.TestSupport.tmp_root!("attribution-pre-push-#{name}-#{install}")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    origin = Path.join(root, "origin.git")
    workspace = Path.join(root, "workspace")
    File.mkdir_p!(origin)
    git!(origin, ["init", "--bare", "--quiet", "--initial-branch=main"])
    git!(root, ["clone", "--quiet", origin, workspace])
    git!(workspace, ["checkout", "--quiet", "-B", "main"])
    git!(workspace, ["config", "user.name", "Test User"])
    git!(workspace, ["config", "user.email", "test@example.com"])
    commit!(workspace, @ai_message)
    git!(workspace, ["push", "--quiet", "origin", "main"])

    case install do
      :script -> {_output, 0} = System.cmd(@installer_path, [workspace], stderr_to_stdout: true)
      :guard -> :ok = AttributionGuard.install(workspace)
    end

    workspace
  end

  # Commits bypass the commit-msg hook so a trailer survives for the pre-push guard to see.
  defp commit!(workspace, message) do
    git!(workspace, ["-c", "core.hooksPath=/dev/null", "commit", "--quiet", "--allow-empty", "-m", message])
    String.trim(git!(workspace, ["rev-parse", "HEAD"]))
  end

  defp push(workspace, branch) do
    System.cmd("git", ["-C", workspace, "push", "origin", branch], stderr_to_stdout: true)
  end

  defp git!(directory, args) do
    {output, 0} = System.cmd("git", ["-C", directory | args], stderr_to_stdout: true)
    output
  end
end
