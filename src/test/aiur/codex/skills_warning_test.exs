defmodule Aiur.Codex.SkillsWarningTest do
  use Aiur.TestSupport, async: false

  alias Aiur.Codex.{CodingAgent, SkillsWarning}
  alias Aiur.Config.Paths

  setup do
    root = Aiur.TestSupport.tmp_root!("skills-warning")
    File.mkdir_p!(root)
    %{root: root}
  end

  test "launch warns and records the resolved node_modules path under symlinked skills", %{root: root} do
    home = Path.join(root, "home")
    skills = Path.join(root, "skills-tree")
    target = Path.join([root, "repository", "skill"])
    node_modules = Path.join(target, "node_modules")
    File.mkdir_p!(home)
    File.mkdir_p!(skills)
    File.mkdir_p!(node_modules)
    File.ln_s!(skills, Path.join(home, "skills"))
    File.ln_s!(target, Path.join(skills, "linked-skill"))

    workspace = Path.join(Aiur.Config.workspace_root(), "skills-warning")
    File.mkdir_p!(workspace)
    script = Path.join(root, "failing-app-server")
    File.write!(script, "#!/bin/sh\nexit 23\n")
    File.chmod!(script, 0o700)
    write_workflow_file!(Aiur.Workflow.workflow_file_path(), codex_command: script)

    log =
      ExUnit.CaptureLog.capture_log(fn ->
        assert {:error, _reason} =
                 CodingAgent.start_session(workspace,
                   identifier: "skills-warning",
                   attempt_id: "skills-warning:attempt",
                   env: [{"CODEX_HOME", home}]
                 )
      end)

    assert log =~ "Codex skills contain node_modules"
    assert log =~ node_modules
    path = Path.join(Paths.log_root_dir(), "#{Paths.repo_name()}.skills-warning.startup-failures.ndjson")
    records = path |> File.read!() |> String.split("\n", trim: true) |> Enum.map(&Jason.decode!/1)
    warning = Enum.find(records, &(&1["reason_class"] == "skills_node_modules"))
    assert warning["attempt_id"] == "skills-warning:attempt"
    assert warning["diagnostic"] =~ node_modules
  end

  test "the scan respects its depth and directory budgets", %{root: root} do
    home = Path.join(root, "home")
    node_modules = Path.join([home, "skills", "a", "b", "node_modules"])
    File.mkdir_p!(node_modules)

    assert SkillsWarning.find_node_modules(home, max_depth: 3, max_directories: 4, timeout_ms: :infinity) == node_modules
    assert SkillsWarning.find_node_modules(home, max_depth: 2, timeout_ms: :infinity) == nil
    assert SkillsWarning.find_node_modules(home, max_directories: 3, timeout_ms: :infinity) == nil
  end

  test "warning preserves ordinary token names while escaping controls and redacting secret values", %{root: root} do
    home = Path.join(root, "home")
    node_modules = Path.join([home, "skills", "token-folder", "credential-library", "secret=private-value", "line\nbreak", "node_modules"])
    File.mkdir_p!(node_modules)

    log =
      ExUnit.CaptureLog.capture_log(fn ->
        assert :ok = SkillsWarning.warn(root, nil, identifier: "sensitive-skills", env: [{"CODEX_HOME", home}])
      end)

    path = Path.join(Paths.log_root_dir(), "#{Paths.repo_name()}.sensitive-skills.startup-failures.ndjson")
    diagnostic = path |> File.read!() |> String.trim() |> Jason.decode!() |> Map.fetch!("diagnostic")

    for message <- [log, diagnostic] do
      assert message =~ "token-folder"
      assert message =~ "credential-library"
      assert message =~ "secret=[redacted]"
      assert message =~ "line\\nbreak"
      refute message =~ "private-value"
      refute message =~ "line\nbreak"
    end
  end

  test "the scan follows links without repeatedly listing a directory cycle", %{root: root} do
    home = Path.join(root, "home")
    skills = Path.join(home, "skills")
    File.mkdir_p!(skills)
    File.ln_s!(skills, Path.join(skills, "cycle"))
    parent = self()

    list_dir = fn path ->
      send(parent, {:listed, path})
      File.ls(path)
    end

    assert SkillsWarning.find_node_modules(home, list_dir: list_dir, timeout_ms: :infinity) == nil
    assert_received {:listed, ^skills}
    refute_received {:listed, _}
  end

  test "an earlier alias does not hide a later node_modules directory", %{root: root} do
    home = Path.join(root, "home")
    skills = Path.join(home, "skills")
    node_modules = Path.join([skills, "z", "node_modules"])
    File.mkdir_p!(node_modules)
    File.ln_s!(node_modules, Path.join(skills, "a"))
    list_dir = fn path -> if path == skills, do: {:ok, ["a", "z"]}, else: File.ls(path) end

    assert SkillsWarning.find_node_modules(home, list_dir: list_dir, timeout_ms: :infinity) == node_modules
  end

  test "direct node_modules takes priority when a directory has many other entries", %{root: root} do
    home = Path.join(root, "home")
    skills = Path.join(home, "skills")
    node_modules = Path.join(skills, "node_modules")
    File.mkdir_p!(node_modules)
    File.write!(Path.join(skills, "one"), "")
    File.write!(Path.join(skills, "two"), "")
    list_dir = fn path -> if path == skills, do: {:ok, ["one", "two", "node_modules"]}, else: File.ls(path) end

    assert SkillsWarning.find_node_modules(home, list_dir: list_dir, max_directories: 2, timeout_ms: :infinity) == node_modules
  end

  test "a stalled directory read does not hold up launch", %{root: root} do
    home = Path.join(root, "home")
    File.mkdir_p!(Path.join(home, "skills"))
    parent = self()

    list_dir = fn _path ->
      send(parent, :listing_started)

      receive do
        :continue -> {:ok, []}
      end
    end

    task = Task.async(fn -> SkillsWarning.find_node_modules(home, list_dir: list_dir, timeout_ms: 100) end)
    receive_barrier(:listing_started)
    assert Task.await(task, 1_000) == nil
  end
end
