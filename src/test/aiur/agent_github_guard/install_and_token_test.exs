defmodule Aiur.AgentGitHubGuard.InstallAndTokenTest do
  use Aiur.AgentGitHubGuardCase, async: true

  test "installs the companion host-budget broker alongside the gh wrapper", context do
    assert File.regular?(AgentGitHubGuard.budget_broker_path(context.workspace))
    assert File.stat!(AgentGitHubGuard.budget_broker_path(context.workspace)).mode |> Bitwise.band(0o111) != 0

    metrics_path = Path.join(AgentGitHubGuard.bin_dir(context.workspace), "github_budget_metrics.py")
    assert File.regular?(metrics_path)
    assert File.read!(metrics_path) =~ "def receive_requests"

    socket_client = Path.join(AgentGitHubGuard.bin_dir(context.workspace), "aiur-github-budget-socket")
    assert File.regular?(socket_client)
    assert File.read!(socket_client) =~ "socket.AF_UNIX"
  end

  test "a re-install replaces a stale workspace broker and logs the refresh", context do
    installed = AgentGitHubGuard.budget_broker_path(context.workspace)

    # The setup install is current; make the workspace's copy stale (a broker
    # embedded under an older daemon release) before re-installing.
    File.write!(installed, "#!/usr/bin/env python3\nraise SystemExit('stale')\n")
    File.chmod!(installed, 0o755)

    log =
      capture_log(fn ->
        assert :ok = AgentGitHubGuard.install(context.workspace)
      end)

    # The one-line evidence the module offers that agent-side 304 reconciliation
    # was restored, now under test rather than untested observability (#2307
    # review).
    assert log =~ "refreshing stale agent budget broker"
    refute File.read!(installed) =~ "SystemExit('stale')"
  end

  test "legacy credential files are removed and daemon tokens are never written", context do
    token_file = Path.join(context.state_path, "agent-token")
    File.mkdir_p!(context.state_path)
    File.write!(token_file, "stale-token\n")

    assert :no_credential = AgentGitHubGuard.ensure_agent_token_file(token: "daemon-token", path: token_file)
    refute File.exists?(token_file)
  end

  test "remote install removes the legacy credential and never embeds a token" do
    script =
      AgentGitHubGuard.remote_install_script("/work/aiur/remote",
        token: "remote-bot-pat",
        remote_host: "worker-1"
      )

    assert script =~ "rm -f \"$HOME/.aiur/github-budget/agent-token\""
    assert script =~ "legacy agent GitHub credential could not be removed"
    refute script =~ "remote-bot-pat"
  end

  test "a local install does not touch the legacy remote credential" do
    script = AgentGitHubGuard.remote_install_script("/work/aiur/local", token: "local-token")
    refute script =~ "rm -f \"$HOME/.aiur/github-budget/agent-token\""
    refute script =~ "local-token"
  end

  test "keeps the Executor wrapper outside the budget state directory" do
    refute String.starts_with?(AgentGitHubGuard.host_bin_dir(), Budget.state_dir())
  end

  # ---------------------------------------------------------------------------
  # Agents cannot approve or merge (the human merge gate)
  #
  # These test the documented bypass, not the existence of a wrapper. The real
  # attack is `env -u GITHUB_TOKEN -u GH_TOKEN gh pr review --approve`: with the
  # tokens gone, `gh` used to fall back to the operator's keyring account, which
  # is the sole branch-protection bypass actor. Each case therefore asserts that
  # the real `gh` was never reached at all.
  # ---------------------------------------------------------------------------

  test "provisions an agent-private, empty gh config dir", context do
    directory = AgentGitHubGuard.gh_config_dir(context.workspace)

    assert File.dir?(directory)
    assert File.ls!(directory) == []
    assert String.starts_with?(directory, context.workspace)
  end

  test "refuses a pull-request merge from an agent workspace", context do
    assert {output, 77} = run_guard(context, ["pr", "merge", "1670", "--squash"])

    assert output =~ "agents cannot approve or merge pull requests"
    refute File.exists?(context.calls)
  end

  test "refuses a raw handoff-state label write from an agent workspace", context do
    for args <- [
          ["issue", "edit", "7822", "--add-label", "agent:ci-wait"],
          ["issue", "edit", "7822", "--add-label=agent:human-review"],
          ["api", "repos/o/r/issues/7822/labels", "-f", "labels[]=agent:ci-wait"]
        ] do
      assert {output, 77} = run_guard(context, args)
      assert output =~ "aiur_set_ticket_state"
    end

    refute File.exists?(context.calls)
  end

  test "an unrelated or removing label edit is not refused as a handoff write", context do
    {output, _} = run_guard(context, ["issue", "edit", "7822", "--remove-label", "agent:ci-wait", "--add-label", "bug"])
    refute output =~ "aiur_set_ticket_state"
  end

  test "refuses an approval even when the agent strips both token variables", context do
    assert {output, 77} =
             run_agent_guard(
               context,
               ["pr", "review", "1670", "--approve"],
               Enum.reject(guard_env(context), fn {name, _value} -> name in ["GITHUB_TOKEN", "GH_TOKEN"] end)
             )

    assert output =~ "agents cannot approve or merge pull requests"
    refute File.exists?(context.calls)
  end

  test "refuses a merge even when the agent clears the workspace marker", context do
    # Agent context is decided by where the wrapper is installed, so `$0` — not
    # an environment variable an agent can unset — carries the decision.
    assert {_output, 77} =
             run_agent_guard(
               context,
               ["pr", "merge", "1670"],
               Enum.reject(guard_env(context), fn {name, _value} -> name == "AIUR_AGENT_WORKSPACE" end)
             )

    refute File.exists?(context.calls)
  end

  test "refuses the REST and GraphQL forms of approve and merge", context do
    assert {_output, 77} = run_guard(context, ["api", "-X", "PUT", "repos/owner/repo/pulls/7/merge"])
    assert {_output, 77} = run_guard(context, ["api", "-X", "POST", "repos/owner/repo/pulls/7/reviews", "-f", "event=APPROVE"])
    assert {_output, 77} = run_guard(context, ["api", "repos/owner/repo/pulls/7/reviews", "-f", "event=APPROVE"])

    assert {_output, 77} =
             run_guard(context, ["api", "graphql", "-f", "query=mutation { mergePullRequest(input: {pullRequestId: \"x\"}) { clientMutationId } }"])

    refute File.exists?(context.calls)
  end

  test "refuses agent submissions to the GitHub merge queue", context do
    query = "mutation { enqueuePullRequest(input: {pullRequestId: \"x\"}) { clientMutationId } }"
    assert {output, 77} = run_guard(context, ["api", "graphql", "-f", "query=#{query}"])
    assert output =~ "agents cannot approve or merge pull requests"
    refute File.exists?(context.calls)
  end

  test "refuses a GraphQL mutation whose document the guard cannot read", context do
    # `--input` and `-F query=@file` hand gh a document that never appears in
    # argv, so no mutation name is visible to match. The request would carry
    # `addPullRequestReview` with the agent PAT, and branch protection does not
    # stop an approval.
    assert {output, 77} = run_guard(context, ["api", "graphql", "--input", "mutation.json"])
    assert output =~ "agents cannot approve or merge pull requests"

    assert {_output, 77} = run_guard(context, ["api", "graphql", "--input=mutation.json"])
    assert {_output, 77} = run_guard(context, ["api", "graphql", "--input", "-"])

    for query_file_argument <- [
          ["-F", "query=@mutation.graphql"],
          ["-Fquery=@mutation.graphql"],
          ["-F=query=@mutation.graphql"],
          ["-f", "query=@-"],
          ["-fquery=@mutation.graphql"],
          ["-f=query=@mutation.graphql"],
          ["--field=query=@mutation.graphql"],
          ["--raw-field=query=@mutation.graphql"]
        ] do
      assert {_output, 77} = run_guard(context, ["api", "graphql" | query_file_argument])
    end

    refute File.exists?(context.calls)
  end

  test "allows an inline non-merge GraphQL mutation with a file-backed variable", context do
    body_file = Path.join(context.tmp_dir, "workpad.md")
    File.write!(body_file, "Merge is a human decision; this agent does not self-merge.\n")

    query =
      "mutation($id: ID!, $body: String!) { updateIssueComment(input: {id: $id, body: $body}) { clientMutationId } }"

    assert {"ok\n", 0} =
             run_guard(context, [
               "api",
               "graphql",
               "-f",
               "query=#{query}",
               "-f",
               "id=comment-id",
               "-F",
               "body=@#{body_file}"
             ])

    assert File.read!(context.calls) == "api graphql\n"
  end

  test "refuses gh aliases and any command name the guard cannot recognise", context do
    # The denylist keys on the command name, so an alias renames the command out
    # of its reach: `alias set zz "pr merge"` then `zz 7` is a two-command merge.
    assert {output, 77} = run_guard(context, ["alias", "set", "zz", "pr merge"])
    assert output =~ "refusing a command this guard cannot inspect"

    assert {_output, 77} = run_guard(context, ["alias", "delete", "zz"])
    assert {_output, 77} = run_guard(context, ["alias", "import", "aliases.yml"])
    assert {_output, 77} = run_guard(context, ["zz", "7"])

    refute File.exists?(context.calls)
  end

  test "refuses approve flags in every spelling gh accepts", context do
    assert {output, 77} = run_guard(context, ["pr", "review", "7", "--approve=true"])
    assert output =~ "agents cannot approve or merge pull requests"

    assert {_output, 77} = run_guard(context, ["pr", "review", "7", "-a"])
    assert {_output, 77} = run_guard(context, ["pr", "review", "7", "-ab", "body"])
    assert {_output, 77} = run_guard(context, ["pr", "review", "7", "-a=true"])

    refute File.exists?(context.calls)
  end

  test "refuses the merge-gate REST endpoints that need no pull request", context do
    # Each of these advances the protected branch with no review recorded.
    assert {_output, 77} = run_guard(context, ["api", "-X", "POST", "repos/owner/repo/merges", "-f", "base=main", "-f", "head=feature"])

    assert {_output, 77} =
             run_guard(context, ["api", "-X", "PATCH", "repos/owner/repo/git/refs/heads/main", "-f", "sha=deadbeef"])

    assert {_output, 77} = run_guard(context, ["api", "-X", "POST", "repos/owner/repo/git/refs", "-f", "ref=refs/heads/main"])
    assert {_output, 77} = run_guard(context, ["api", "-X", "PUT", "repos/owner/repo/pulls/7/update-branch"])

    refute File.exists?(context.calls)
  end

  test "refuses gh pr update-branch during post-handoff states but permits it in progress", context do
    assert {output, 77} =
             run_guard(context, ["pr", "update-branch", "42", "--repo", "owner/other"],
               FAKE_GH_FORMAT_OUTPUT: "priority:2 agent:human-review\\n",
               FAKE_GH_FORMAT_ARGS: context.calls
             )

    assert output =~ "ticket #1670 is handed off"
    assert output =~ "if GitHub reports the PR CONFLICTING or a reviewer asked for integration"
    assert File.read!(context.calls) =~ "repos/aiur-team/aiur/issues/1670"

    File.rm!(context.calls)

    assert {"ok\n", 0} =
             run_guard(context, ["pr", "update-branch", "42"],
               FAKE_GH_FORMAT_OUTPUT: "priority:2 agent:in-progress\\n",
               FAKE_GH_FORMAT_ARGS: context.calls
             )
  end

  test "refuses gh pr update-branch for an approved PR in the merge queue", context do
    File.write!(context.fake_gh, """
    #!/bin/sh
    case "$*" in
      *issues/1670*) echo agent:in-progress ;;
      *'pr view 42 --repo owner/other'*) echo https://github.com/owner/other/pull/42 ;;
      *'api graphql'*'r=other'*'n=42'*) echo "${FAKE_APPROVED_AND_QUEUED:-true}" ;;
      *) echo UPDATED ;;
    esac
    """)

    args = ["pr", "update-branch", "42", "--repo", "owner/other", "--rebase"]
    assert {output, 77} = run_guard(context, args)
    assert output =~ "approved PR #42 is in the merge queue"
    refute output =~ "UPDATED"

    assert {"UPDATED\n", 0} = run_guard(context, args, FAKE_APPROVED_AND_QUEUED: "false")
  end

  # Disarming the gate is as good as passing it: an agent that can delete branch
  # protection, rewrite a ruleset, or dispatch a workflow that merges with
  # `GITHUB_TOKEN` has removed the control every other denial here relies on.
  test "refuses the ways an agent could disarm the merge gate instead of passing it", context do
    assert {_output, 77} = run_guard(context, ["api", "-X", "DELETE", "repos/owner/repo/branches/main/protection"])

    assert {_output, 77} =
             run_guard(context, ["api", "-X", "PUT", "repos/owner/repo/branches/main/protection", "-f", "enforce_admins=false"])

    assert {_output, 77} = run_guard(context, ["api", "-X", "POST", "repos/owner/repo/rulesets", "-f", "name=open"])
    assert {_output, 77} = run_guard(context, ["workflow", "run", "merge.yml"])

    assert {_output, 77} =
             run_guard(context, ["api", "-X", "POST", "repos/owner/repo/actions/workflows/9/dispatches", "-f", "ref=main"])

    assert {_output, 77} = run_guard(context, ["api", "-X", "POST", "repos/owner/repo/dispatches", "-f", "event_type=merge"])

    refute File.exists?(context.calls)
  end

  test "still allows reading branch protection and listing workflows", context do
    assert {"ok\n", 0} = run_guard(context, ["api", "repos/owner/repo/branches/main/protection"])
    assert {"ok\n", 0} = run_guard(context, ["workflow", "list"])
    assert {"ok\n", 0} = run_guard(context, ["workflow", "view", "ci.yml"])
  end

  test "still allows the reads and non-approving reviews an agent legitimately needs", context do
    assert {"ok\n", 0} = run_guard(context, ["api", "repos/owner/repo/pulls/7/reviews"])
    assert {"ok\n", 0} = run_guard(context, ["pr", "view", "1670"])
    assert {"ok\n", 0} = run_guard(context, ["pr", "review", "1670", "--comment", "--body", "looks reasonable"])

    assert File.read!(context.calls) =~ "pr view"
  end
end
