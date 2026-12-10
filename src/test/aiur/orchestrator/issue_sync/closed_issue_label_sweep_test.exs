defmodule Aiur.Orchestrator.IssueSync.ClosedIssueLabelSweepTest do
  use ExUnit.Case, async: true

  test "sweep reads through the budget guard, previews closed and retired labels, and stops on hold" do
    root = Aiur.TestSupport.tmp_root!("closed-issue-label-sweep")
    File.mkdir_p!(root)
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    script = Path.expand("../../../../../scripts/sweep-closed-issue-labels.mts", __DIR__)
    trace = Path.join(root, "writes")
    install_gh_access_stub(root)
    env = [{"PATH", root <> ":" <> System.fetch_env!("PATH")}, {"SWEEP_TEST_TRACE", trace}]

    assert {preview, 0} = System.cmd("node", [script, "--dry-run", "owner/repo"], env: env, stderr_to_stdout: true)
    assert preview =~ "Would remove agent:todo from #1"
    assert preview =~ "Would remove agent:todo from #101"
    assert preview =~ "Would remove agent:body-fix from #2"
    refute preview =~ "#500"
    refute File.exists?(trace)

    assert {output, 75} = System.cmd("node", [script, "--apply", "owner/repo"], env: env, stderr_to_stdout: true)
    assert output =~ "github budget hold resource=core"
    assert File.read!(trace) == "repos/owner/repo/issues/1/labels/agent%3Atodo\n"
  end

  defp install_gh_access_stub(root) do
    stub = Path.join(root, "gh-access")

    File.write!(stub, """
    #!/usr/bin/env node
    const { appendFileSync } = require("node:fs");
    const assert = require("node:assert/strict");
    assert.equal(process.env.AIUR_GITHUB_BUDGET_ENABLED, "1");
    assert.equal(process.env.AIUR_GITHUB_STATE_CACHE_BYPASS, "1");
    const [command, endpoint, method, route] = process.argv.slice(2);
    assert.equal(command, "api");
    if (endpoint === "--method") {
      assert.equal(method, "DELETE");
      appendFileSync(process.env.SWEEP_TEST_TRACE, route + "\\n");
      console.error("aiur: github budget hold resource=core reset_at_ms=100000");
      process.exit(75);
    }
    const url = new URL(endpoint, "https://api.github.com");
    const state = url.searchParams.get("state");
    const label = url.searchParams.get("labels");
    const issue = (number, state, name) => ({number, state, labels: [{name}]});
    let body = [];
    if (endpoint.endsWith("/issues/1")) {
      body = issue(1, "closed", "agent:todo");
    } else if (label === "agent:todo" && state === "closed") {
      body = url.searchParams.get("page") === "1"
        ? Array.from({length: 100}, (_, n) => issue(n + 1, state, label))
        : [issue(101, state, label), {...issue(500, state, label), pull_request: {}}];
    } else if (label === "agent:body-fix" && state === "open") {
      body = [issue(2, state, label)];
    }
    console.log(JSON.stringify(body));
    """)

    File.chmod!(stub, 0o755)
  end
end
