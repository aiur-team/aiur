defmodule Aiur.AgentGitMergeQueuePushGuardTest do
  use ExUnit.Case, async: true
  @moduletag :tmp_dir

  alias Aiur.{AgentGitHubGuard, TestGit}

  setup %{tmp_dir: root} do
    workspace = Path.join(root, "4200")
    File.mkdir_p!(workspace)
    :ok = AgentGitHubGuard.install(workspace)
    bin = AgentGitHubGuard.bin_dir(workspace)
    # Inside an agent workspace PATH resolves `git` to the guard itself; a fake
    # that execs the guard recurses without end (it took the host down once).
    real_git = TestGit.executable()
    refute real_git =~ ".aiur-runtime/bin", "resolved the agent git guard instead of the real git"

    # Stands in for the governed gh: answers queue GraphQL and ticket-label REST reads.
    File.write!(
      Path.join(bin, "gh"),
      "#!/bin/sh\ncase \"$*\" in *graphql*) printf '%s\\n' \"${FAKE_QUEUE_STATE:-false MERGEABLE APPROVED}\" ;; *issues/*join*) printf '%s\\n' \"${FAKE_TICKET_LABELS:-priority:2 agent:in-progress}\" ;; *issues/*) printf '%s\\n' \"${FAKE_TICKET_LABELS:-priority:2 agent:in-progress}\" | tr ' ' '\\n' ;; *) exit 1 ;; esac\n"
    )

    File.chmod!(Path.join(bin, "gh"), 0o755)

    # Real git for everything but the push itself, which must not reach GitHub.
    fake_git = Path.join(root, "git")

    File.write!(
      fake_git,
      "#!/bin/sh\n[ -z \"${FAKE_GIT_ENTERED:-}\" ] || { echo 'fake git re-entered' >&2; exit 97; }\nexport FAKE_GIT_ENTERED=1\nfor a in \"$@\"; do [ \"$a\" = push ] && { echo PUSHED; exit 0; }; done\nexec #{real_git} \"$@\"\n"
    )

    File.chmod!(fake_git, 0o755)

    for args <- [["init", "--quiet", "-b", "aiur/4200-x"], ["remote", "add", "origin", "https://github.com/owner/repo.git"]] do
      assert {_, 0} = TestGit.cmd(["-C", workspace | args])
    end

    assert {_, 0} =
             TestGit.cmd(["-C", workspace, "-c", "user.name=Agent Test", "-c", "user.email=test@example.com", "commit", "--allow-empty", "--quiet", "-m", "initial"])

    {:ok, workspace: workspace, git: Path.join(bin, "git"), fake_git: fake_git}
  end

  defp push(context, state, args \\ ["origin", "HEAD"], ticket_state \\ "agent:in-progress", labels \\ nil) do
    run_guard(context, ["push" | args], [
      {"AIUR_GITHUB_REPO", "owner/repo"},
      {"AIUR_AGENT_WORKSPACE", context.workspace},
      {"FAKE_QUEUE_STATE", state},
      {"FAKE_TICKET_LABELS", labels || "priority:2 " <> ticket_state}
    ])
  end

  defp run_guard(context, args, env) do
    # The wrapper itself runs git reads before reaching the fake push. Keep
    # them independent of Git configuration and credentials on the runner.
    System.cmd(context.git, ["-C", context.workspace | args],
      env:
        TestGit.isolated_env() ++
          [
            {"AIUR_REAL_GIT", context.fake_git},
            {"AIUR_OWNERSHIP_FENCE_SOCKET", nil},
            {"AIUR_GITHUB_CREDENTIAL_FILE", nil},
            {"GH_TOKEN", nil},
            {"GITHUB_TOKEN", nil}
          ] ++ env,
      stderr_to_stdout: true
    )
  end

  test "refuses a push to a pull request that is in the merge queue", context do
    for args <- [["origin", "HEAD"], [], ["origin", "+aiur/4200-x"], ["origin", "HEAD:refs/heads/aiur/4200-x"]] do
      assert {output, 64} = push(context, "true MERGEABLE APPROVED", args)
      assert output =~ "is in the merge queue"
      refute output =~ "PUSHED"
    end
  end

  test "refuses a local base merge on an approved queued PR before moving HEAD", context do
    assert {_, 0} = TestGit.cmd(["-C", context.workspace, "branch", "main"])

    merge = fn queue_state ->
      run_guard(context, ["merge", "--no-edit", "main"], [{"AIUR_BASE_BRANCH", "main"}, {"FAKE_QUEUE_STATE", queue_state}])
    end

    assert {output, 64} = merge.("true MERGEABLE APPROVED")
    assert output =~ "pushing a base merge would remove it"
    assert {"Already up to date.\n", 0} = merge.("false MERGEABLE APPROVED")
  end

  test "allows the push when the queued pull request is conflicting or has changes requested", context do
    assert {"PUSHED\n", 0} = push(context, "true CONFLICTING APPROVED")
    assert {"PUSHED\n", 0} = push(context, "true MERGEABLE CHANGES_REQUESTED")
  end

  test "allows pushes that cannot dequeue the pull request", context do
    assert {"PUSHED\n", 0} = push(context, "false MERGEABLE APPROVED")
    # No answer from GitHub: fail open rather than block every push.
    assert {"PUSHED\n", 0} = push(context, "")
    # A rescue ref is not the pull request's head branch.
    assert {"PUSHED\n", 0} = push(context, "true MERGEABLE APPROVED", ["origin", "HEAD:refs/heads/rescue/4200"])
  end

  test "refuses pushes while the ticket is handed off and allows review rework", context do
    for state <- ["agent:human-review", "agent:ci-wait"] do
      for label_order <- [:priority_first, :state_first] do
        ticket_labels = if label_order == :priority_first, do: "priority:2 " <> state, else: state <> " priority:2"
        assert {output, 64} = push(context, "false MERGEABLE APPROVED", ["origin", "HEAD"], state, ticket_labels)
        assert output =~ "if GitHub reports the PR CONFLICTING or a reviewer asked for integration"
        assert output =~ "first move the ticket to agent:in-progress"
        refute output =~ "PUSHED"
      end
    end

    assert {"PUSHED\n", 0} = push(context, "false MERGEABLE APPROVED", ["origin", "HEAD"], "agent:rework")
  end

  test "refuses detached pushes to a branch ref after handoff", context do
    assert {_, 0} = TestGit.cmd(["-C", context.workspace, "checkout", "--detach"])
    assert {"", 1} = TestGit.cmd(["-C", context.workspace, "symbolic-ref", "--quiet", "HEAD"])

    assert {output, 64} = push(context, "false MERGEABLE APPROVED", ["origin", "HEAD:refs/heads/aiur/4200-x"], "agent:human-review")
    assert output =~ "ticket #4200 is handed off"
    refute output =~ "PUSHED"
  end
end
