defmodule Aiur.Init.ExecutorReminderTest do
  use ExUnit.Case, async: true

  alias Aiur.Init.ExecutorReminder

  @root Path.expand("../../../..", __DIR__)
  @reminder "Operating aiur? Load the `aiur-run` skill first. (Ticket workers load `aiur-agent`.)"

  test "repository SessionStart injects the reminder only for non-workers" do
    settings = read_settings(@root)
    assert command_output(settings, nil) == {@reminder <> "\n", 0}
    assert command_output(settings, "/worker") == {"", 0}
  end

  test "consumer setup adds the same hook and instruction while preserving existing settings" do
    root = Aiur.TestSupport.tmp_root!("executor-reminder")
    on_exit(fn -> Aiur.TestCleanup.rm_rf!(root) end)
    settings_path = Path.join(root, ".claude/settings.json")
    agents_path = Path.join(root, "AGENTS.md")
    File.mkdir_p!(Path.dirname(settings_path))
    File.write!(settings_path, ~s({"permissions":{"deny":["Bash"]},"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"AIUR_EXECUTOR_HOOK=1 echo existing"}]}]}}))
    File.write!(agents_path, "Existing project instructions\n")

    assert :ok = ExecutorReminder.install(root)
    assert :ok = ExecutorReminder.install(root)
    assert File.read!(agents_path) == @reminder <> "\n\nExisting project instructions\n"
    settings = read_settings(root)
    assert settings["permissions"] == %{"deny" => ["Bash"]}
    assert length(get_in(settings, ["hooks", "SessionStart"])) == 2
    assert command_output(settings, nil) == {@reminder <> "\n", 0}
    assert command_output(settings, "/worker") == {"", 0}
  end

  defp read_settings(root), do: root |> Path.join(".claude/settings.json") |> File.read!() |> Jason.decode!()

  defp command_output(settings, workspace) do
    [command] = for group <- settings["hooks"]["SessionStart"], hook <- group["hooks"], String.contains?(hook["command"], @reminder), do: hook["command"]
    System.cmd("sh", ["-c", command], env: [{"AIUR_AGENT_WORKSPACE", workspace}])
  end
end
