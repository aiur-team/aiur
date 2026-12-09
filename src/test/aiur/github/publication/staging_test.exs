defmodule Aiur.GitHub.Publication.StagingTest do
  use ExUnit.Case, async: true

  alias Aiur.GitHub.Publication.Staging

  @moduletag :tmp_dir

  # A rejected PAT must fail the push, not fall through to an operator helper.
  test "the push environment disables configured credential helpers", %{tmp_dir: home} do
    File.write!(Path.join(home, ".gitconfig"), "[credential]\n\thelper = \"!f() { echo username=x; echo password=leaked; }; f\"\n")
    # Agent workspaces put a credential-injecting `git` wrapper first on PATH.
    path = System.get_env("PATH", "") |> String.split(":") |> Enum.reject(&String.contains?(&1, ".aiur-runtime")) |> Enum.join(":")
    env = [{"PATH", path}, {"HOME", home}, {"XDG_CONFIG_HOME", home} | Staging.push_env("machine-user-pat")]

    {output, _status} =
      System.cmd("sh", ["-c", "printf 'protocol=https\\nhost=github.com\\n\\n' | git credential fill"], env: env, stderr_to_stdout: true)

    assert output =~ "terminal prompts disabled"

    refute output =~ "leaked"
  end
end
