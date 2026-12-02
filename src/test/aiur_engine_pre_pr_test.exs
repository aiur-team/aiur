defmodule AiurEnginePrePrTest do
  use ExUnit.Case, async: false
  import Aiur.PrePrFixture

  @engine Path.expand("../../packaging/npm/aiur-cli/libexec/aiur-engine.sh", __DIR__)
  @shim Path.expand("../../scripts/aiurdev", __DIR__)

  test "pre-pr snapshots origin main without merging it into the checkout" do
    fixture = fixture("conflict")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])
    File.write!(Path.join(repo, "collision.txt"), "feature\n")
    git!(repo, ["add", "collision.txt"])
    git!(repo, ["commit", "-m", "feature"])
    git!(repo, ["switch", "main"])
    File.write!(Path.join(repo, "collision.txt"), "main\n")
    git!(repo, ["commit", "-am", "main"])
    git!(repo, ["switch", "feature"])
    feature_head = git_output!(repo, ["rev-parse", "HEAD"])

    {output, status} = run_pre_pr(fixture, repo)

    assert status == 1
    assert output =~ "PASS base origin/main"
    assert output =~ "Base SHA:"
    assert output =~ "Result: FAIL"
    assert length(Regex.scan(~r/--- aiur pre-pr result/, output)) == 1
    assert output =~ "--- end aiur pre-pr result ---\n"
    assert git_output!(repo, ["status", "--porcelain"]) == ""
    assert git_output!(repo, ["rev-parse", "HEAD"]) == feature_head
    assert File.read!(Path.join(repo, "collision.txt")) == "feature\n"
    refute File.exists?(Path.join(fixture, "home/.aiur"))
    refute Enum.any?(File.ls!(fixture), &String.starts_with?(&1, "aiur-pre-pr."))
  end

  test "pre-pr does not merge main after two non-conflicting base moves" do
    fixture = fixture("two-base-moves")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])
    File.write!(Path.join(repo, "feature.txt"), "feature\n")
    git!(repo, ["add", "feature.txt"])
    git!(repo, ["commit", "-m", "feature change"])
    git!(repo, ["switch", "main"])

    for name <- ["main-one.txt", "main-two.txt"] do
      File.write!(Path.join(repo, name), "#{name}\n")
      git!(repo, ["add", name])
      git!(repo, ["commit", "-m", "move main #{name}"])
    end

    git!(repo, ["switch", "feature"])
    head = git_output!(repo, ["rev-parse", "HEAD"])
    commit_count = git_output!(repo, ["rev-list", "--count", "HEAD"])
    tree = git_output!(repo, ["rev-parse", "HEAD^{tree}"])

    {_output, _status} = run_pre_pr(fixture, repo)

    assert git_output!(repo, ["rev-parse", "HEAD"]) == head
    assert git_output!(repo, ["rev-list", "--count", "HEAD"]) == commit_count
    assert git_output!(repo, ["rev-parse", "HEAD^{tree}"]) == tree
    assert git_output!(repo, ["status", "--porcelain"]) == ""
  end

  test "PR body refresh fixes stale head and writes plain base evidence" do
    fixture = fixture("body-refresh")
    repo = Path.join(fixture, "repo")
    sha = git_output!(repo, ["rev-parse", "HEAD"])
    pr_json = Path.join(fixture, "pr.json")

    body =
      "## Summary\n\n- `kept` as written -> here\n\n## Local tests\n\nPolicy: partial\nTested head: " <>
        String.duplicate("a", 40) <>
        "\nBase: `main` @ `" <>
        sha <>
        "`\nSelection: focused\n- `mix test` -> pass\n" <>
        "- `mix credo --strict` (changed files) -> no issues\n- `mix lint` on src -> pass\n"

    # Each refresh rewrites pr.json, so every run starts again from this seed.
    File.write!(
      Path.join(fixture, "pr-seed.json"),
      Jason.encode!(%{"number" => 123, "body" => body})
    )

    File.write!(
      Path.join(fixture, "bin/gh"),
      """
      #!/usr/bin/env bash
      if [[ "$*" == *createdAt* ]]; then
        jq -n --arg sha "#{sha}" --arg body "$(cat "#{fixture}/edited-body.md")" --arg created_at "2026-01-01T00:00:00Z" '{created_at: $created_at, body: $body, head: {sha: $sha}}'
      elif [[ "$*" == *headRefOid* ]]; then
        poll=$(( $(cat "#{fixture}/polls" 2>/dev/null || echo 0) + 1 ))
        echo "$poll" > "#{fixture}/polls"
        (( poll > ${FAKE_MAX_POLLS:-99} )) && exit 3
        if (( poll >= ${FAKE_HEAD_FROM_POLL:-1} )); then echo '{"head":{"sha":"#{sha}"}}'; else echo '{"head":{"sha":"#{String.duplicate("b", 40)}"}}'; fi
      elif [[ "$*" == *pulls/123* ]]; then
        [[ "${FAIL_EDIT:-0}" == 1 ]] && exit 7
        while (($#)); do
          if [[ "$1" == --input ]]; then
            command python3 -c 'import json, pathlib, sys; pathlib.Path(sys.argv[2]).write_text(json.load(open(sys.argv[1]))["body"])' "$2" "#{fixture}/edited-body.md"
            exit $?
          fi
          shift
        done
        exit 8
      else
        exit 9
      fi
      """
    )

    File.chmod!(Path.join(fixture, "bin/gh"), 0o755)

    File.write!(
      Path.join(fixture, "refresh-wrapper.sh"),
      """
      source "#{@engine}"
      python3() {
        if [[ "$1" == scripts/check-pr-body.py ]]; then
          [[ "$2" == --pr-json ]] || return 1
          [[ $(jq -r '.head.sha' "$3") == $(git rev-parse HEAD) ]] || return 1
          local body
          body="$(jq -r '.body' "$3")"
          [[ "$body" == *"Tested head: $(git rev-parse HEAD)"* ]] || return 1
          [[ "$body" == *"Base: main @ #{sha}"* ]] || return 1
        else
          command python3 "$@"
        fi
      }
      refresh_pr_body_evidence "#{pr_json}" main "#{sha}"
      """
    )

    {output, status} = run_refresh(fixture, repo, [])

    assert status == 0, output
    refreshed = File.read!(Path.join(fixture, "edited-body.md"))
    assert refreshed =~ "Tested head: #{sha}\n"
    assert refreshed =~ "Base: main @ #{sha}\n"
    refute refreshed =~ "Tested head: `"
    refute refreshed =~ "Base: `"
    # #6143: the refresh moves a note out from between the closing backtick and ->, inside Local tests only.
    assert refreshed =~ "- `mix credo --strict` -> no issues (changed files)\n"
    assert refreshed =~ "- `mix lint` -> pass (on src)\n"
    assert refreshed =~ "- `mix test` -> pass\n"
    assert refreshed =~ "- `kept` as written -> here\n"

    {output, failed_refresh} = run_refresh(fixture, repo, [{"FAIL_EDIT", "1"}])

    assert failed_refresh == 1
    assert File.read!(Path.join(fixture, "polls")) == "1\n", output

    # GitHub never reports the pushed head: fail after exactly the injected bound.
    {output, never} =
      run_refresh(fixture, repo, [
        {"FAKE_HEAD_FROM_POLL", "1000"},
        {"FAKE_MAX_POLLS", "3"},
        {"AIUR_PRE_PR_REFRESH_ATTEMPTS", "3"}
      ])

    assert never == 1
    assert output =~ "did not report pushed head #{sha}"
    assert File.read!(Path.join(fixture, "polls")) == "3\n"

    # GitHub reports the pushed head on poll 3: pass.
    {output, late} =
      run_refresh(fixture, repo, [
        {"FAKE_HEAD_FROM_POLL", "3"},
        {"FAKE_MAX_POLLS", "3"},
        {"AIUR_PRE_PR_REFRESH_ATTEMPTS", "3"}
      ])

    assert late == 0, output
    assert File.read!(Path.join(fixture, "polls")) == "3\n"
  end

  test "full selection defers coverage partitions to CI and runs matching reader tests" do
    fixture = fixture("gate")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])
    File.mkdir_p!(Path.join(repo, "src/lib"))
    File.mkdir_p!(Path.join(repo, "src/test"))
    File.write!(Path.join(repo, "src/lib/changed.ex"), "defmodule Changed do end\n")

    File.write!(
      Path.join(repo, "src/test/changed_reader_test.exs"),
      "assert File.read!(\"src/lib/changed.ex\")\n"
    )

    File.write!(Path.join(repo, "src/test/changed_mention_test.exs"), "# src/lib/changed.ex\n")

    git!(repo, ["add", "."])
    git!(repo, ["commit", "-m", "change source"])

    {output, status} = run_pre_pr(fixture, repo)

    assert status == 1
    assert output =~ "FAIL mix format --check-formatted"

    assert output =~
             "NOTE full selection (fixture requires full suite); running discovered reader tests locally; CI owns the full coverage partitions"

    refute File.exists?(Path.join(fixture, "coverage-partitions"))

    assert output =~ "PASS reader tests"
    assert File.read!(Path.join(fixture, "reader-tests")) =~ "changed_reader_test.exs"
    refute File.read!(Path.join(fixture, "reader-tests")) =~ "changed_mention_test.exs"
    refute File.exists?(Path.join(fixture, "make-ci-ran"))
    assert File.read!(Path.join(fixture, "test-env")) == "clean\n"

    temp_dirs =
      fixture
      |> then(&Path.join(&1, "test-tmpdirs"))
      |> File.read!()
      |> String.split("\n", trim: true)

    assert length(temp_dirs) == 1
    assert Enum.all?(temp_dirs, &String.starts_with?(&1, Path.join(fixture, "aiur-pre-pr.")))
    assert output =~ "Result: FAIL"
    assert length(Regex.scan(~r/--- aiur pre-pr result/, output)) == 1

    assert :binary.match(output, "--- end aiur pre-pr result ---") <
             :binary.match(output, "format failure")

    refute File.exists?(Path.join(fixture, "home/.aiur"))
    refute Enum.any?(File.ls!(fixture), &String.starts_with?(&1, "aiur-pre-pr."))
  end

  test "reader selection matches a basename in a Path.join call" do
    fixture = fixture("basename-reader")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])
    skill = Path.join(repo, ".claude/skills/aiur-agent")
    File.mkdir_p!(skill)
    File.write!(Path.join(skill, "dev-loop.md"), "worker instruction\n")
    File.mkdir_p!(Path.join(repo, "src/test"))

    File.write!(
      Path.join(repo, "src/test/dev_loop_reader_test.exs"),
      "File.read!(Path.join(skill, \"dev-loop.md\"))\n"
    )

    git!(repo, ["add", "."])
    git!(repo, ["commit", "-m", "edit skill doc"])

    {output, _status} = run_pre_pr(fixture, repo)

    assert output =~ "PASS reader tests"
    assert File.read!(Path.join(fixture, "test-command")) =~ "dev_loop_reader_test.exs"
  end

  test "selector command failure is reported as a failure" do
    fixture = fixture("selector-failure")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])

    {output, status} = run_pre_pr(fixture, repo, selector_mode: "failure")

    assert status == 1
    assert output =~ "FAIL affected tests selection"
    assert output =~ "Result: FAIL"
    refute output =~ "PASS affected tests"
  end

  test "unknown selector status is reported as a failure" do
    fixture = fixture("selector-unknown")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])

    {output, status} = run_pre_pr(fixture, repo, selector_mode: "unknown")

    assert status == 1
    assert output =~ "FAIL affected tests selection (invalid selector response)"
    refute output =~ "PASS affected tests"
  end

  test "scoped selector runs its selected test files" do
    fixture = fixture("scoped-tests")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])
    File.mkdir_p!(Path.join(repo, "src/test"))
    File.write!(Path.join(repo, "src/test/scoped_test.exs"), "assert true\n")
    git!(repo, ["add", "."])
    git!(repo, ["commit", "-m", "add scoped test"])

    {output, status} = run_pre_pr(fixture, repo, selector_mode: "scoped")

    assert status == 1
    assert output =~ "PASS affected tests"
    assert File.read!(Path.join(fixture, "test-command")) =~ "test/scoped_test.exs"
    assert File.read!(Path.join(fixture, "nice-command")) =~ "-n 10"
  end

  test "pre-pr activates mise before isolating the scoped test environment" do
    fixture = fixture("mise-before-isolation")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])
    File.cp!(Path.expand("../../scripts/with-test-environment.sh", __DIR__), Path.join(repo, "scripts/with-test-environment.sh"))
    git!(repo, ["add", "."])
    git!(repo, ["commit", "-m", "add shared test runner"])

    mise = Path.join(fixture, "bin/mise")
    mix = Path.join(fixture, "bin/mix")
    File.rename!(mise, mise <> "-original")

    File.write!(mise, """
    #!/usr/bin/env bash
    if [[ "$*" == *"mix test"* ]]; then
      [[ "$HOME" == "#{fixture}/home" ]] || exit 79
      shift 2
      exec "$@"
    fi
    exec "#{mise}-original" "$@"
    """)

    File.write!(mix, """
    #!/usr/bin/env bash
    [[ "$HOME" != "#{fixture}/home" && -d "$HOME" ]] || exit 80
    echo "$*" > "#{fixture}/shared-test-command"
    """)

    Enum.each([mise, mix], &File.chmod!(&1, 0o755))
    {output, 0} = run_pre_pr(fixture, repo, selector_mode: "scoped", gate_mode: "pass")
    assert output =~ "PASS affected tests"
    assert File.read!(Path.join(fixture, "shared-test-command")) == "test --max-cases 4 test/scoped_test.exs\n"
  end

  test "shared support that selects no tests refuses pre-pr" do
    fixture = fixture("empty-support-selection")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])
    File.mkdir_p!(Path.join(repo, "src/test/support"))
    File.write!(Path.join(repo, "src/test/support/helper.exs"), "# shared support\n")
    git!(repo, ["add", "."])
    git!(repo, ["commit", "-m", "change test support"])

    {output, status} = run_pre_pr(fixture, repo, selector_mode: "empty")

    assert status == 1
    assert output =~ "FAIL affected tests (shared support changed but no tests were selected)"
    assert output =~ "Result: FAIL"
  end

  test "reader failures identify test files the branch did not edit" do
    fixture = fixture("unedited-reader")
    repo = Path.join(fixture, "repo")
    File.mkdir_p!(Path.join(repo, "src/lib"))
    File.mkdir_p!(Path.join(repo, "src/test"))
    File.write!(Path.join(repo, "src/lib/changed.ex"), "base\n")

    File.write!(
      Path.join(repo, "src/test/unmodified_reader_test.exs"),
      "File.read!(\"src/lib/changed.ex\")\n"
    )

    git!(repo, ["add", "."])
    git!(repo, ["commit", "-m", "base reader fixture"])
    git!(repo, ["switch", "-c", "feature"])
    File.write!(Path.join(repo, "src/lib/changed.ex"), "branch\n")
    git!(repo, ["commit", "-am", "edit source"])

    {output, status} = run_pre_pr(fixture, repo, reader_mode: "failure")

    assert status == 1
    assert output =~ "FAIL reader tests"

    assert output =~
             "NOTE failing test files not edited by this branch: src/test/unmodified_reader_test.exs"
  end

  test "missing jq and rg fail closed" do
    for missing <- ["jq", "rg"] do
      fixture = fixture("missing-#{missing}")
      repo = Path.join(fixture, "repo")
      git!(repo, ["switch", "-c", "feature"])

      {output, status} = run_pre_pr(fixture, repo, missing_tool: missing)

      assert status == 1
      assert output =~ "FAIL required command: #{missing}"
      refute output =~ "PASS"
    end
  end

  test "successful full-suite fallback says which checks were not run" do
    fixture = fixture("not-run")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])

    {output, status} = run_pre_pr(fixture, repo, gate_mode: "pass")

    assert status == 0
    assert output =~ "PASS pinned layout assets"
    assert File.read!(Path.join(fixture, "npm-command")) =~ "ci --ignore-scripts"
    assert File.read!(Path.join(fixture, "npm-command")) =~ "run vendor:elk -- --check"
    assert output =~ "Result: PASS (full CI suite not run)"
    assert output =~ "Not run: Credo and specs (make lint), dialyzer, full CI suite"
  end

  test "missing Node and npm reports an actionable pinned-layout prerequisite" do
    fixture = fixture("missing-npm")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])
    {output, status} = run_pre_pr(fixture, repo, missing_tool: "npm")

    assert status == 1
    assert output =~ "FAIL pinned layout assets"
    assert output =~ "Node/npm required"
    assert output =~ "npm ci --ignore-scripts"
    assert output =~ "Result: FAIL"
  end

  # The dev shim marks pre-pr as a retryable control command; its tests must not inherit that.
  test "pre-pr through the dev shim keeps control retry flags out of tests" do
    fixture = fixture("dev-shim")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])
    File.ln_s!(Path.expand("../../packaging", __DIR__), Path.join(repo, "packaging"))
    File.write!(Path.join(repo, ".git/info/exclude"), "/packaging\n")

    {output, _status} =
      System.cmd("bash", [@shim, "pre-pr"],
        cd: repo,
        env: [
          {"AIUR_REPO_ROOT", repo},
          {"AIUR_SKIP_BUILD", "1"},
          {"AIUR_AGENT_WORKSPACE", repo},
          {"AIUR_BASE_BRANCH", "main"},
          {"PRE_PR_SELECTOR_MODE", "scoped"},
          {"HOME", Path.join(fixture, "home")},
          {"TMPDIR", fixture},
          {"TMUX", nil},
          {"PATH", Path.join(fixture, "bin") <> ":" <> System.get_env("PATH")}
        ],
        stderr_to_stdout: true
      )

    assert output =~ "--- aiur pre-pr result"
    assert File.read!(Path.join(fixture, "test-env")) == "clean\n", output
  end

  test "structural gate gives its subprocesses the pinned toolchain" do
    fixture = fixture("structure-toolchain")
    repo = Path.join(fixture, "repo")

    File.write!(Path.join(repo, "scripts/check-pr-structure.py"), """
    import subprocess
    assert subprocess.check_output(["pinned-tool"], text=True).strip() == "pinned version"
    """)

    git!(repo, ["commit", "-am", "add structural tool probe"])
    {output, status} = run_with_installed_tools(fixture, repo)

    assert status == 0, output
    assert output =~ "PASS check-pr-structure"
  end

  test "isolated reader HOME reuses the installed toolchain" do
    fixture = fixture("reader-toolchain")
    repo = Path.join(fixture, "repo")
    git!(repo, ["switch", "-c", "feature"])
    File.mkdir_p!(Path.join(repo, "src/test"))
    File.write!(Path.join(repo, "src/test/reader_test.exs"), "File.read!(\"collision.txt\")\n")
    File.write!(Path.join(repo, "collision.txt"), "feature\n")
    git!(repo, ["add", "."])
    git!(repo, ["commit", "-m", "add reader fixture"])

    {output, status} = run_with_installed_tools(fixture, repo)

    refute File.exists?(Path.join(fixture, "install-attempt")), output
    assert status == 0, output
    assert output =~ "PASS reader tests"
    assert File.read!(Path.join(fixture, "reader-home")) =~ Path.join(fixture, "aiur-pre-pr.")
  end

  defp run_with_installed_tools(fixture, repo) do
    home = Path.join(fixture, "home")
    tool = Path.join(home, ".local/share/mise/installs/pinned-tool/1/bin/pinned-tool")
    File.mkdir_p!(Path.dirname(tool))
    File.write!(tool, "#!/bin/sh\necho 'pinned version'\n")
    File.chmod!(tool, 0o755)
    mise = Path.join(fixture, "bin/mise")
    File.rename!(mise, mise <> "-fixture")

    File.write!(mise, """
    #!/usr/bin/env bash
    data_dir="${MISE_DATA_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/mise}"
    tool_bin="$data_dir/installs/pinned-tool/1/bin"
    if [[ "$*" == *"mix test"* ]]; then
      echo "$HOME" > "#{fixture}/reader-home"
      test -x "$tool_bin/pinned-tool" || { touch "#{fixture}/install-attempt"; exit 1; }
    fi
    if [[ "$*" == *check-pr-structure.py* ]]; then
      shift 2
      PATH="$tool_bin:$PATH" exec "$@"
    fi
    exec "$0-fixture" "$@"
    """)

    File.chmod!(mise, 0o755)

    System.cmd("bash", [@engine, "pre-pr"],
      cd: repo,
      env: [
        {"HOME", home},
        {"MISE_DATA_DIR", nil},
        {"XDG_DATA_HOME", nil},
        {"TMPDIR", fixture},
        {"BASH_ENV", nil},
        {"PRE_PR_GATE_MODE", "pass"},
        {"PATH", Path.join(fixture, "bin") <> ":" <> System.get_env("PATH")}
      ],
      stderr_to_stdout: true
    )
  end

  defp run_refresh(fixture, repo, env) do
    File.rm(Path.join(fixture, "polls"))
    File.cp!(Path.join(fixture, "pr-seed.json"), Path.join(fixture, "pr.json"))

    System.cmd("bash", [Path.join(fixture, "refresh-wrapper.sh")],
      cd: repo,
      env:
        [
          {"PATH", Path.join(fixture, "bin") <> ":" <> System.get_env("PATH")},
          # An agent shell hook would put the real gh guard back ahead of the fake gh.
          {"BASH_ENV", nil},
          {"AIUR_PRE_PR_REFRESH_INTERVAL", "0"}
        ] ++ env,
      stderr_to_stdout: true
    )
  end

  defp git_output!(repo, args), do: repo |> git!(args) |> String.trim()
end
