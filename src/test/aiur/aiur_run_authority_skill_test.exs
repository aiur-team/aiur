defmodule Aiur.AiurRunAuthoritySkillTest do
  use ExUnit.Case, async: true

  @repo_root Path.expand("../../..", __DIR__)

  test "debug evidence never implies external issue mutation authority" do
    skill = read(".claude/skills/aiur-run/SKILL.md")
    executor = read(".claude/skills/aiur-run/references/executor.md")

    contract = read(".claude/skills/aiur-run/references/run-contract.md")

    assert contract =~ "Record external issue\nmutation authority separately"
    assert skill =~ "controls evidence capture and never"
    assert skill =~ "separately\nrecorded authority"
    assert executor =~ "`--debug` controls evidence capture only"
    assert executor =~ "never grants\nauthority to create or comment"
    assert executor =~ "requires separate, explicit\nauthority recorded"

    for source <- [skill, contract, executor] do
      refute source =~ "standing consent"
      refute source =~ "debug run:"
      refute source =~ "non-debug run:"
      refute source =~ "file a sanitized Aiur bug automatically"
    end
  end

  test "merge-gate refusal surfaces GitHub's exact rule detail without an admin attempt" do
    executor = read(".claude/skills/aiur-run/references/review-and-merge.md")

    assert executor =~ "<loaded-aiur-run-skill>/scripts/diagnose-pr-merge-gate.sh"
    assert executor =~ "GitHub's exact active-rule"
    assert executor =~ ~s(name: "merge.rule-violation")
    assert executor =~ "needs_attention: true"
    assert executor =~ "do not spend another review or use\n`--admin` as a diagnostic probe"
    assert File.exists?(Path.join(@repo_root, ".claude/skills/aiur-run/scripts/diagnose-pr-merge-gate.sh"))
  end

  test "worker push guidance sends publication through the daemon" do
    dev_loop = read(".claude/skills/aiur-agent/dev-loop.md")

    assert dev_loop =~ "`aiur_publish` tool"
    assert dev_loop =~ "Do not run `git push` or `gh pr create`."
    assert dev_loop =~ "no GitHub credential or"
    refute dev_loop =~ "AIUR_GITHUB_CREDENTIAL_FILE"
  end

  defp read(path), do: File.read!(Path.join(@repo_root, path))
end
