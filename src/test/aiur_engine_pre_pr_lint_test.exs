defmodule AiurEnginePrePrLintTest do
  use ExUnit.Case, async: false
  import Aiur.PrePrFixture

  @root Path.expand("../..", __DIR__)

  test "the CI lint action calls the shared guards" do
    assert File.read!(Path.join(@root, ".github/actions/lint-guards/action.yml")) =~ ~r/^\s+run: bash scripts\/lint-guards\.sh --ci$/m
  end

  test "pre-pr rejects a private component reference through the shared guards" do
    fixture = fixture("lint-components")
    repo = Path.join(fixture, "repo")
    gate = File.read!(Path.join(@root, "scripts/lint-guards.sh"))
    File.write!(Path.join(repo, "scripts/lint-guards.sh"), gate)

    # Run the real component check, with unrelated guards reduced to successful fixture commands.
    for script <- ["generate-reference-tables.py", "check-docker-path-deps.py"] do
      File.write!(Path.join(repo, "scripts/#{script}"), "")
    end

    cli_guard = Path.join(repo, "website/docs-app/scripts/check-cli-reference.sh")
    File.mkdir_p!(Path.dirname(cli_guard))
    File.write!(cli_guard, "exit 0\n")

    component_ci = Path.join(repo, "scripts/check-components-ci.sh")

    File.write!(component_ci, """
    export AIUR_COMPONENTS_ROOT=#{repo}
    exec python3 #{Path.join(@root, "scripts/check-components.py")} --rules elixir --require-elixir
    """)

    component_fixture = Path.join(@root, "scripts/components/fixtures/private_module_fails")
    File.cp_r!(Path.join(component_fixture, "src/lib"), Path.join(repo, "src/lib"))
    File.cp!(Path.join(component_fixture, "components.json"), Path.join(repo, "components.json"))
    File.cp!(Path.join(@root, "components.schema.json"), Path.join(repo, "components.schema.json"))

    {output, status} =
      System.cmd("python3", ["-c", "from components.public_fixtures import complete_fixture; from pathlib import Path; complete_fixture(Path('.'))"],
        cd: repo,
        env: [{"PYTHONPATH", Path.join(@root, "scripts")}],
        stderr_to_stdout: true
      )

    assert status == 0, output

    File.mkdir_p!(Path.join(repo, "scripts/components/node_modules"))
    File.write!(Path.join(repo, ".gitignore"), "/scripts/components/node_modules/\n")
    File.write!(Path.join(repo, "scripts/components/package-lock.json"), "{}")
    File.write!(Path.join(repo, "scripts/components/package.json"), "{}")
    git!(repo, ["switch", "-c", "feature"])
    git!(repo, ["add", "."])
    git!(repo, ["commit", "-m", "plant private component reference"])

    {output, status} = run_pre_pr(fixture, repo, gate_mode: "pass", selector_mode: "empty")

    assert status == 1, output
    assert output =~ "FAIL lint-guards"
    assert output =~ "components: R-private a -> B.Internal"
    assert output =~ "Result: FAIL"
  end
end
